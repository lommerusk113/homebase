#!/usr/bin/env node
// Spike: drive `claude -p --input-format stream-json --output-format stream-json` directly, no SDK.
// Usage: node scripts/spike-stream-json.mjs <scenario> <throwaway-dir> [sessionId]
// Scenarios: init | perm | ask | interrupt | compact | queue | resume
// Every line sent (→) and received (←) is printed as-is, so the output is the evidence.
// Uses `--model haiku`; run only in a throwaway dir, with fresh session ids.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';

const [scenario, dir = process.cwd(), givenId] = process.argv.slice(2);

class Session {
  events = [];
  #buf = '';
  #waiters = [];
  constructor(dir, extra = []) {
    mkdirSync(dir, { recursive: true });
    // The same flags the Agent SDK passes (sdk.mjs): stream-json both ways, --verbose is required for stream-json output,
    // --permission-prompt-tool stdio makes permission asks arrive as can_use_tool control_requests.
    const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      '--model', 'haiku', '--permission-prompt-tool', 'stdio', ...extra];
    this.p = spawn('claude', args, { cwd: dir, stdio: ['pipe', 'pipe', 'inherit'] });
    this.p.stdout.on('data', (d) => this.#onData(String(d)));
    this.exited = new Promise((r) => this.p.on('exit', (code) => { this.#log('exit', code); r(code); }));
  }
  #log(dir, x) { console.log(`${dir} ${typeof x === 'string' ? x : JSON.stringify(x)}`); }
  #onData(s) {
    this.#buf += s;
    let i;
    while ((i = this.#buf.indexOf('\n')) >= 0) {
      const line = this.#buf.slice(0, i); this.#buf = this.#buf.slice(i + 1);
      if (!line.trim()) { continue; }
      this.#log('←', line.length > 600 ? line.slice(0, 600) + '…' : line);
      const ev = JSON.parse(line);
      this.events.push(ev);
      this.#waiters = this.#waiters.filter((w) => !w(ev));
    }
  }
  send(o) { this.#log('→', o); this.p.stdin.write(JSON.stringify(o) + '\n'); }
  user(text) { this.send({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null }); }
  // control_request → resolves with the matching control_response
  control(request) {
    const request_id = randomUUID();
    const got = this.waitFor((e) => e.type === 'control_response' && e.response?.request_id === request_id);
    this.send({ type: 'control_request', request_id, request });
    return got;
  }
  // answer a control_request that came from the CLI (can_use_tool)
  reply(req, response) {
    this.send({ type: 'control_response', response: { subtype: 'success', request_id: req.request_id, response } });
  }
  waitFor(pred, ms = 90000) {
    const old = this.events.find(pred);
    if (old) { return Promise.resolve(old); }
    return new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('timeout waiting for event')), ms);
      this.#waiters.push((e) => { if (pred(e)) { clearTimeout(t); res(e); return true; } return false; });
    });
  }
  // wait for the next `result` after `n` results already seen
  result(n = 0) { return this.waitFor(((c) => (e) => e.type === 'result' && ++c > n)(0)); }
  resultCount() { return this.events.filter((e) => e.type === 'result').length; }
  async close() { this.p.stdin.end(); await Promise.race([this.exited, new Promise((r) => setTimeout(r, 5000))]); this.p.kill(); }
}

const isCan = (e) => e.type === 'control_request' && e.request.subtype === 'can_use_tool';
const sid = givenId || randomUUID();

if (scenario === 'init') { // 1: handshake, one turn
  const s = new Session(dir, ['--session-id', sid]);
  const init = await s.control({ subtype: 'initialize' });
  s.user('Reply with exactly: pong');
  await s.result();
  await s.close();
  console.log('session', sid, 'initialize keys', Object.keys(init.response.response ?? {}).join(','));
}

if (scenario === 'resume') { // 2: second run resumes the first by id
  const s = new Session(dir, ['--resume', sid]);
  await s.control({ subtype: 'initialize' });
  s.user('What word did I ask you to remember, and what word did I ask you to reply with first? Be brief.');
  await s.result();
  await s.close();
}

if (scenario === 'perm') { // 3a: permission prompt as data
  const s = new Session(dir, ['--session-id', sid, '--permission-mode', 'default']);
  await s.control({ subtype: 'initialize' });
  s.user('Run the bash command `touch spike-file && ls` and show me its output.');
  const req = await s.waitFor(isCan);
  s.reply(req, { behavior: 'allow', updatedInput: req.request.input });
  await s.result();
  await s.close();
}

if (scenario === 'ask') { // 3b: AskUserQuestion as data
  const s = new Session(dir, ['--session-id', sid]);
  await s.control({ subtype: 'initialize' });
  s.user('Use the AskUserQuestion tool to ask me "Which colour?" with options Red and Blue, then tell me which one I picked.');
  const req = await s.waitFor((e) => isCan(e) && e.request.tool_name === 'AskUserQuestion');
  const q = req.request.input.questions[0];
  s.reply(req, { behavior: 'allow', updatedInput: { ...req.request.input, answers: { [q.question]: q.options[1].label } } });
  await s.result();
  await s.close();
}

if (scenario === 'interrupt') { // 4: interrupt mid-turn, then a new turn still works
  const s = new Session(dir, ['--session-id', sid, '--permission-mode', 'bypassPermissions']);
  await s.control({ subtype: 'initialize' });
  s.user('Run the bash command `python3 -c "import time; time.sleep(60)"` and then say done.');
  await s.waitFor((e) => e.type === 'assistant' && JSON.stringify(e.message.content).includes('tool_use'));
  await s.control({ subtype: 'interrupt' });
  await s.result();
  s.user('Reply with exactly: alive');
  await s.result(1);
  await s.close();
}

if (scenario === 'compact') { // 5: /compact as a user message
  const s = new Session(dir, ['--session-id', sid]);
  await s.control({ subtype: 'initialize' });
  s.user('Remember the number 4242. Reply: ok');
  await s.result();
  s.user('/compact');
  await s.result(1);
  await s.close();
}

if (scenario === 'queue' || scenario === 'queue-later') { // 6: message mid-turn, and message during a compaction
  const later = scenario === 'queue-later'; // priority:'later' = own turn after the current one instead of folded in
  const s = new Session(dir, ['--session-id', sid, '--permission-mode', 'bypassPermissions']);
  await s.control({ subtype: 'initialize' });
  s.user('Remember the number 4242. Reply: ok');
  await s.result();
  s.user('Run the bash command `python3 -c "import time; time.sleep(8)"` and then say first-done.');
  await s.waitFor((e) => e.type === 'assistant' && JSON.stringify(e.message.content).includes('tool_use'));
  s.send({ type: 'user', message: { role: 'user', content: 'Now reply with exactly: second-done' }, parent_tool_use_id: null, ...(later && { priority: 'later' }) });
  await s.result(1);
  if (later) { await s.result(2); }
  const n = s.resultCount();
  s.user('/compact');
  await s.waitFor((e) => e.type === 'system' && e.subtype === 'status' && e.status === 'compacting');
  s.user('What number did I ask you to remember? Digits only.'); // sent while compacting
  await s.result(n);
  await s.result(n + 1);
  await s.close();
}

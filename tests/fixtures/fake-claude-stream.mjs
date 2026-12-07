#!/usr/bin/env node
// Stand-in for `claude -p --input-format stream-json --output-format stream-json` in tests (never the real claude): reads one JSON
// object per line from stdin and replays the lines the real one printed in docs/spike-stream-json.md. Everything it receives is
// appended to $FAKE_LOG, so a test can see what the server wrote. The user text picks the script:
//   "ask"      a Bash can_use_tool request, the turn goes on once it is answered (allow or deny is logged)
//   "question" an AskUserQuestion with two questions
//   "sleep"    a long turn that only an interrupt control_request ends
//   "sleep <ms>" a turn that ends by itself after ms (or on an interrupt)
//   Homebase's RESUMED note: a turn of FAKE_RESUME_MS (default 1500) ms, so a resumed helper is seen working, then finishes
//   "/compact…" status compacting, then compact_boundary, then result
//   anything else: hook noise, an assistant line, result (the text is echoed)
// A file $FAKE_LOG.die makes the next start exit at once with 127 (as `env: claude: No such file or directory`), and is removed.
// With FAKE_TRANSCRIPT=1 (tests/scenarios) it also writes the transcript entries Claude Code would (tests/fixtures/transcript.mjs).
import { appendFileSync, existsSync, rmSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { transcript, idOf } from './transcript.mjs';

const log = o => appendFileSync(process.env.FAKE_LOG, `${JSON.stringify(o)}\n`);
const out = o => process.stdout.write(`${JSON.stringify(o)}\n`);
const id = idOf(process.argv.slice(2).join(' ').split(/\s+/));
const t = process.env.FAKE_TRANSCRIPT && id ? transcript(id, process.cwd(), 'sdk-cli') : null;
let reply = null; // the transcript's reply for the turn's result
const result = () => {
    t?.reply(reply ?? 'done');
    reply = null;
    out({ type: 'result', subtype: 'success', is_error: false });
};
const said = text => {
    reply = text;
    out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } });
};
const asks = new Map(); // request_id -> what to do with its answer
const turns = []; // user lines waiting for their turn; a "later" one runs after the current

if (existsSync(`${process.env.FAKE_LOG}.die`)) {
    rmSync(`${process.env.FAKE_LOG}.die`);
    process.stderr.write('env: claude: No such file or directory\n');
    process.exit(127);
}
log({ args: process.argv.slice(2), pid: process.pid });
process.stdout.write('login shell banner, not json\n');

let busy = false;
const next = () => {
    if (busy || !turns.length) {
        return;
    }
    busy = true;
    const text = turns.shift();
    t?.user(text);
    out({ type: 'system', subtype: 'hook_started', hook_name: 'SessionStart', output: 'x'.repeat(5000) });
    out({ type: 'rate_limit_event' });
    if (text === 'ask') {
        const id = `ask-${Math.random().toString(36).slice(2)}`;
        asks.set(id, 'turn');
        out({ type: 'control_request', request_id: id, request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'touch spike-file' }, tool_use_id: 'toolu_1' } });
    } else if (text === 'question') {
        const id = 'q-1';
        asks.set(id, 'turn');
        out({ type: 'control_request', request_id: id, request: { subtype: 'can_use_tool', tool_name: 'AskUserQuestion', tool_use_id: 'toolu_2', input: { questions: [
            { question: 'Which colour?', options: [{ label: 'Red' }, { label: 'Blue' }] }, { question: 'Which size?', options: [{ label: 'S' }, { label: 'L' }] }] } } });
    } else if (text === 'sleep') {
        t?.said('Working on it.'); // Claude writes as it works; an interrupt right after the prompt would not end the turn in the transcript
        asks.set('sleeping', 'interrupt');
    } else if (/^sleep \d+$/.test(text) || text.startsWith('Homebase restarted during your turn')) {
        t?.said('Working on it.');
        asks.set('sleeping', 'interrupt');
        setTimeout(() => {
            if (asks.delete('sleeping')) {
                said(`slept ${text}`);
                result();
                busy = false;
                next();
            }
        }, text.startsWith('sleep') ? Number(text.slice(6)) : Number(process.env.FAKE_RESUME_MS ?? 1500));
    } else if (text.startsWith('/compact')) {
        out({ type: 'system', subtype: 'status', status: 'compacting' });
        setTimeout(() => {
            out({ type: 'system', subtype: 'status', status: null, compact_result: 'success' });
            out({ type: 'system', subtype: 'compact_boundary', compact_metadata: { trigger: 'manual' } });
            result();
            busy = false;
            next();
        }, 150);
    } else {
        said(`echo ${text}`);
        result();
        busy = false;
        next();
    }
};

createInterface({ input: process.stdin }).on('line', line => {
    const m = JSON.parse(line);
    log(m);
    if (m.type === 'user') {
        turns.push(m.message.content);
        next();
    } else if (m.type === 'control_request' && m.request.subtype === 'interrupt') {
        out({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: { still_queued: [] } } });
        if (asks.delete('sleeping')) {
            t?.interrupted();
            reply = null;
            out({ type: 'result', subtype: 'error_during_execution', is_error: false });
            busy = false;
            next();
        }
    } else if (m.type === 'control_response' && asks.delete(m.response.request_id)) {
        said(`got ${m.response.response.behavior}`);
        result();
        busy = false;
        next();
    }
}).on('close', () => process.exit(0));

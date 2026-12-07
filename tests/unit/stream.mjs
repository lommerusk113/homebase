// The stream driver for helpers (server/stream.mjs): the line parser, the state mapping, and a child that is a fake `claude`
// speaking the protocol (tests/fixtures/fake-claude-stream.mjs). Never the real claude.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseLine, fresh, reduce, stateOf, questionOf, startChild, send, interrupt, answer, view, stop, stepIn, shutdown, resumeOpen, openTurns, RESUMED, _forget } from '../../server/stream.mjs';
import { attachState } from '../../server/sessions.mjs';
import { facts, processOf, paneState } from '../../server/liveness.mjs';
// liveness facts with these tmux names, no open turn (the stream children are the real ones)
const F = (names = []) => facts(names, null, { open: [] });
import { helpers } from '../../server/tmux.mjs';
import { startHelper, closeHelper, helperView } from '../../server/helpers.mjs';
import { send as controlSend } from '../../server/control.mjs';

const FAKE = fileURLToPath(new URL('../fixtures/fake-claude-stream.mjs', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'hb-stream-'));
process.env.HOMEBASE_DIR = dir;
const savedBin = process.env.HOMEBASE_CLAUDE_BIN;
process.env.HOMEBASE_CLAUDE_BIN = FAKE; // lets launch() build its line; the spawn below never runs it through a shell
const uuid = n => `${String(n).padStart(8, '0')}-2222-4333-8444-555555555555`;
const nap = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, what) => {
    for (let i = 0; i < 100; i++) {
        if (fn()) {
            return;
        }
        await nap(50);
    }
    assert.fail(`timed out waiting for ${what}`);
};
const noTmux = async () => { throw new Error('no such session'); };

// the line parser: hook output and noise are dropped (they are kilobytes), a login shell's banner too; the rest comes through
{
    assert.equal(parseLine(JSON.stringify({ type: 'system', subtype: 'hook_started', output: 'x'.repeat(9000) })), null);
    assert.equal(parseLine(JSON.stringify({ type: 'system', subtype: 'hook_response' })), null);
    assert.equal(parseLine('{"type":"rate_limit_event"}'), null);
    assert.equal(parseLine('Last login: Mon Nov 30'), null);
    assert.equal(parseLine('{"type":"result"'), null, 'a cut line');
    assert.equal(parseLine('null'), null);
    assert.equal(parseLine('{"type":"result","subtype":"success"}').type, 'result');
    assert.equal(parseLine('{"type":"system","subtype":"status","status":"compacting"}').status, 'compacting');
    console.log('ok stream line parser');
}

// the state mapping: an open turn is working, a result idles it, a pending request asks, a compaction compacts
{
    const st = fresh();
    const feed = ev => stateOf(reduce(st, ev));
    assert.equal(stateOf(st), 'idle');
    st.turns++; // a user line was sent
    assert.equal(stateOf(st), 'working');
    assert.equal(feed({ type: 'assistant' }), 'working');
    const ask = { type: 'control_request', request_id: 'r1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'touch x' }, tool_use_id: 't1' } };
    assert.equal(feed(ask), 'asking');
    assert.equal(feed({ type: 'control_cancel_request', request_id: 'r1' }), 'working', 'a withdrawn request no longer asks');
    assert.equal(feed({ ...ask, request_id: 'r2' }), 'asking');
    st.pending.delete('r2');
    assert.equal(feed({ type: 'result' }), 'idle');

    // a queued message ("later") is its own turn with its own result: idle only after the second
    st.turns = 2;
    assert.equal(feed({ type: 'result' }), 'working');
    assert.equal(feed({ type: 'result' }), 'idle');
    assert.equal(feed({ type: 'result' }), 'idle', 'a stray result never goes below zero');

    // several messages queued during one turn run together as the next turn, with one result (live: a helper stuck in Doing)
    st.turns = 3;
    assert.equal(feed({ type: 'result' }), 'working');
    assert.equal(feed({ type: 'result' }), 'idle', 'the queued messages ran as one turn');

    // an interrupt ends the turn with a result; a request still pending then is gone with it
    st.turns = 1;
    feed({ ...ask, request_id: 'r3' });
    assert.equal(feed({ type: 'result' }), 'idle');
    assert.equal(st.pending.size, 0);

    // /compact: compacting, then the boundary, then its result
    st.turns = 1;
    assert.equal(feed({ type: 'system', subtype: 'status', status: 'compacting' }), 'compacting');
    assert.equal(feed({ type: 'system', subtype: 'status', status: null }), 'working');
    feed({ type: 'system', subtype: 'status', status: 'compacting' });
    assert.equal(feed({ type: 'system', subtype: 'compact_boundary' }), 'working');
    assert.equal(feed({ type: 'result' }), 'idle');
    // after a restart the CLI may run a turn of its own first (a task notification) whose `result` lands while ours runs on:
    // output after it is a turn again, not idle (helper ff957963 was reaped mid-turn this way)
    const r = fresh();
    r.turns = 1; // the resume note sent
    assert.equal(stateOf(reduce(r, { type: 'result' })), 'idle');
    assert.equal(stateOf(reduce(r, { type: 'assistant', message: { content: [] } })), 'working');
    assert.equal(stateOf(reduce(r, { type: 'result' })), 'idle');
    console.log('ok stream state mapping');
}

// what the card shows: a permission is Yes / No with the command; an AskUserQuestion goes one question at a time
{
    const perm = questionOf({ tool: 'Bash', input: { command: 'git push origin main' } });
    assert.deepEqual([perm.question, perm.options, perm.detail, perm.risky], ['Allow Bash?', ['Yes', 'No'], 'git push origin main', true]);
    assert.equal(questionOf({ tool: 'Edit', input: { file_path: '/x/a.js' } }).risky, false);
    const ask = { tool: 'AskUserQuestion', input: { questions: [{ question: 'Colour?', options: [{ label: 'Red', description: 'warm' }, { label: 'Blue' }] }, { question: 'Size?', options: [{ label: 'S' }] }] } };
    assert.deepEqual([questionOf(ask).question, questionOf(ask).options, questionOf(ask).descriptions], ['Colour?', ['Red', 'Blue'], ['warm', '']]);
    ask.answers = new Map([['Colour?', 'Red']]);
    assert.equal(questionOf(ask).question, 'Size?');
    ask.answers.set('Size?', 'S');
    assert.equal(questionOf(ask), null);
    assert.equal(questionOf(null), null);
    console.log('ok stream card');
}

// the switch: a helper's process is its stream child unless the flag says tmux, it is closed, or a tmux of its own runs (stepped in)
{
    const h = { id: uuid(1) }, saved = process.env.HOMEBASE_HELPER_DRIVER;
    delete process.env.HOMEBASE_HELPER_DRIVER;
    assert.equal(processOf(h.id, F(), h).process, 'gone', 'no child');
    assert.equal(processOf(h.id, facts([], null, { open: [], child: () => ({ state: 'idle', at: 5 }) }), h).process, 'running');
    assert.equal(processOf(h.id, F(['cc-00000001']), h).process, 'stepped-in');
    assert.equal(processOf(h.id, F(), { ...h, closedAt: 1 }).process, 'closed');
    process.env.HOMEBASE_HELPER_DRIVER = 'tmux';
    assert.deepEqual([processOf(h.id, F(), h).process, processOf(h.id, F(['cc-00000001']), h).process], ['gone', 'running'], 'the fallback flag: its tmux');
    if (saved === undefined) {
        delete process.env.HOMEBASE_HELPER_DRIVER;
    } else {
        process.env.HOMEBASE_HELPER_DRIVER = saved;
    }
}

// a child that is a fake claude
{
    delete process.env.HOMEBASE_HELPER_DRIVER;
    const log = join(dir, 'fake.log');
    const lines = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : []);
    const sent = () => lines().filter(l => l.type === 'user');
    // a server started inside a chat's tmux must not hand it on: Claude Code would register the helper in that chat's tmux,
    // and the chat's sends would be refused as if it had been /clear-ed
    Object.assign(process.env, { TMUX: '/tmp/tmux-501/default,1,0', TMUX_PANE: '%0' });
    let launchEnv;
    const opts = { spawn: (shell, args, o) => { launchEnv = o.env; return spawn(process.execPath, [FAKE, args.join(' ')], { ...o, cwd: dir, env: { ...o.env, FAKE_LOG: log } }); }, tm: noTmux };
    const h = { id: uuid(7), model: 'sonnet', title: 'Add labels', cwd: dir, slug: 's' };
    helpers.clear();
    helpers.set(h.id, h);
    const marker = join(dir, 'asking', `${h.id}.json`);
    const sleepy = async cond => { await until(cond, 'the child'); };

    // start: the brief is its first message, a first start names the session, the turn is open until its result
    startChild(h, 'first brief', opts);
    assert.ok(launchEnv && !('TMUX' in launchEnv) && !('TMUX_PANE' in launchEnv), 'the helper gets no tmux env');
    delete process.env.TMUX;
    delete process.env.TMUX_PANE;
    assert.equal(view(h.id).state, 'working');
    await sleepy(() => view(h.id).state === 'idle');
    assert.match(lines()[0].args[0], /--session-id 00000007-2222-4333-8444-555555555555/);
    assert.match(lines()[0].args[0], /-p --input-format stream-json --output-format stream-json --verbose --permission-prompt-tool stdio --permission-mode auto/); // auto like the main chats, or every command asks
    assert.deepEqual(sent().map(l => l.message.content), ['first brief']);

    // a permission: asking with the marker the board reads, answered through control_response, then the turn goes on
    await send(h, 'ask', opts);
    await sleepy(() => view(h.id).state === 'asking');
    assert.equal(view(h.id).question.detail, 'touch spike-file');
    assert.match(JSON.parse(readFileSync(marker, 'utf8')).permission, /Bash/);
    await assert.rejects(send(h, 'more', opts), /answer it in the chat first/, 'a button\'s canned text never declines a question');
    assert.throws(() => answer(h, 1, 'Yes'), /question changed/, 'label must match the option');
    answer(h, 0, 'Yes');
    await sleepy(() => view(h.id).state === 'idle');
    assert.equal(existsSync(marker), false, 'the marker goes with the answer');
    assert.equal(lines().findLast(l => l.type === 'control_response').response.response.behavior, 'allow');
    assert.deepEqual(lines().findLast(l => l.type === 'control_response').response.response.updatedInput, { command: 'touch spike-file' });

    // No denies; typed text declines the question instead of answering it
    await send(h, 'ask', opts);
    await sleepy(() => view(h.id).state === 'asking');
    answer(h, 1, 'No');
    await sleepy(() => view(h.id).state === 'idle');
    assert.equal(lines().findLast(l => l.type === 'control_response').response.response.behavior, 'deny');
    await send(h, 'ask', opts);
    await sleepy(() => view(h.id).state === 'asking');
    await send(h, 'never mind, do this', { ...opts, typed: true });
    await sleepy(() => view(h.id).state === 'idle');
    assert.match(lines().findLast(l => l.type === 'control_response').response.response.message, /replied in the chat/);
    await sleepy(() => sent().at(-1).message.content === 'never mind, do this');

    // two questions: one answer per call, sent together after the last
    await send(h, 'question', opts);
    await sleepy(() => view(h.id).state === 'asking');
    assert.equal(view(h.id).question.question, 'Which colour?');
    answer(h, 1, 'Blue');
    assert.equal(view(h.id).question.question, 'Which size?', 'still asking, the next one');
    assert.equal(lines().filter(l => l.type === 'control_response').length, 3, 'nothing sent to the child yet');
    answer(h, 0, 'S');
    await sleepy(() => view(h.id).state === 'idle');
    assert.deepEqual(lines().findLast(l => l.type === 'control_response').response.response.updatedInput.answers, { 'Which colour?': 'Blue', 'Which size?': 'S' });

    // a message mid-turn is its own queued turn (priority later), a first one is not
    await send(h, 'sleep', opts);
    await sleepy(() => sent().at(-1).message.content === 'sleep');
    assert.equal(sent().at(-1).priority, undefined);
    await send(h, 'second thing', opts);
    await sleepy(() => sent().at(-1).message.content === 'second thing');
    assert.equal(sent().at(-1).priority, 'later');
    assert.equal(view(h.id).state, 'working');
    await interrupt(h);
    await sleepy(() => view(h.id).state === 'idle'); // the interrupted turn's result, then the queued turn's
    assert.equal(lines().filter(l => l.type === 'control_request' && l.request.subtype === 'interrupt').length, 1);

    // /compact: compacting, then the boundary; other slash commands need the terminal
    await send(h, '/compact keep it short', opts);
    await sleepy(() => view(h.id).state === 'compacting');
    const overlay = [{ id: h.id, status: 'idle' }, { id: uuid(8), status: 'idle' }];
    attachState(overlay, F());
    assert.deepEqual(overlay.map(s => [s.status, s.compacting]), [['working', true], ['idle', undefined]], 'the board shows it working; a chat without a child is left alone');
    await sleepy(() => view(h.id).state === 'idle');
    const after = [{ id: h.id, status: 'working' }, { id: uuid(8), status: 'working' }]; // the transcript still reads an open turn
    attachState(after, F());
    assert.deepEqual(after.map(s => [s.status, s.compacting]), [['waiting', false], ['working', undefined]], 'result: no longer working, whatever the transcript says');
    await assert.rejects(send(h, '/model opus', opts), /needs the terminal/);
    await assert.rejects(send(h, '/clear', opts), /needs the terminal/);

    // step in while a turn runs: refused; idle: the child is stopped first, then tmux resumes it
    await send(h, 'sleep', opts);
    await sleepy(() => view(h.id).state === 'working');
    await assert.rejects(stepIn(h, opts), /working/);
    await interrupt(h);
    await sleepy(() => view(h.id).state === 'idle');
    const calls = [];
    const name = await stepIn(h, { tm: async a => { calls.push(a); if (a[0] === 'has-session') { throw new Error('none'); } } });
    assert.equal(name, 'cc-00000007');
    assert.equal(view(h.id), null, 'no stream child while tmux runs');
    assert.deepEqual(calls.at(-1).slice(0, 4), ['new-session', '-d', '-s', 'cc-00000007']);
    assert.ok(calls.at(-1).at(-1).includes(`--resume ${h.id}`) && !calls.at(-1).at(-1).includes('--input-format'), 'the normal interactive resume');

    // while that tmux runs a send is refused here (the caller types into tmux: control.mjs); stepping in again is a no-op
    const live = async () => {};
    await assert.rejects(send(h, 'hello', { ...opts, tm: live }), /stepped into in tmux/);
    assert.equal(await stepIn(h, { tm: live }), 'cc-00000007');
    assert.equal(view(h.id), null);

    // after the tmux is gone (or a restart: no child) the next send resumes the session
    const before = lines().length;
    await send(h, 'back again', opts);
    await sleepy(() => view(h.id)?.state === 'idle' && lines().length > before);
    const resumed = lines().slice(before).find(l => l.args).args[0];
    assert.match(resumed, /--resume 00000007-2222-4333-8444-555555555555/);
    assert.ok(!resumed.includes('--session-id'));
    await sleepy(() => sent().at(-1).message.content === 'back again');

    // stop ends the child (stdin closed); nothing left to interrupt
    assert.equal(await stop(h.id), true);
    assert.equal(view(h.id), null);
    assert.equal(await stop(h.id), false);
    await assert.rejects(interrupt(h), /not running/);
    _forget();
    if (savedBin === undefined) {
        delete process.env.HOMEBASE_CLAUDE_BIN;
    } else {
        process.env.HOMEBASE_CLAUDE_BIN = savedBin;
    }
    rmSync(dir, { recursive: true, force: true });
    console.log('ok stream child');
}

// helpers on the stream driver: no tmux is started, the child gets the brief, a failed start takes the worktree back, a stream
// helper is alive without a tmux, closing stops its child, and control.mjs send() sends to the child (never to a tmux) unless a tmux runs
{
    delete process.env.HOMEBASE_HELPER_DRIVER;
    helpers.clear();
    const tmuxCalls = [], gitCalls = [], begun = [], stopped = [];
    const opts = {
        tm: async a => { tmuxCalls.push(a); }, git: async a => { gitCalls.push(a); return { stdout: a.includes('--git-common-dir') ? '/x/alpha/.git\n' : 'abc123\n' }; },
        now: 1000, newId: () => uuid(21), hex: () => 'beef', stream: true, begin: (h, text) => begun.push([h.id, text]), stop: async id => { stopped.push(id); }
    };
    const parent = { id: uuid(90), cwd: '/x/alpha', project: 'alpha', tmux: 'cc-00000090' };
    const d = mkdtempSync(join(tmpdir(), 'hb-stream-h-'));
    const h = await startHelper(d, parent, { brief: 'Do it', title: 'Add labels' }, opts);
    assert.deepEqual(begun, [[uuid(21), 'Do it']]);
    assert.equal(tmuxCalls.length, 0, 'no tmux for a stream helper');

    // alive with no tmux; a plain exited helper (tmux driver) is not
    const view1 = helperView(h, [], F(), 1000 + 60_000);
    assert.equal(view1.status, 'starting', 'no transcript yet');
    const idle = helperView(h, [{ id: h.id, status: 'idle' }], F(), 1000 + 60_000);
    assert.deepEqual([idle.status, idle.done], ['idle', true]);
    process.env.HOMEBASE_HELPER_DRIVER = 'tmux';
    assert.equal(helperView(h, [{ id: h.id, status: 'idle' }], F(), 1000 + 60_000).status, 'exited', 'the fallback flag: no tmux means exited');
    delete process.env.HOMEBASE_HELPER_DRIVER;
    assert.equal(helperView(h, [{ id: h.id, status: 'idle' }], F(['cc-00000021']), 1000 + 60_000).status, 'idle', 'stepped in: tmux is up');

    // control.send: a refused slash command comes from the stream driver, not tmux
    await assert.rejects(controlSend(h.id, '/model opus', { id: h.id, cwd: d }, { tm: noTmux, reg: async () => null }), /needs the terminal/);
    // and while a tmux of its own runs (stepped in), send() types into it as for any chat
    const typed = [];
    await controlSend(h.id, 'hello', { id: h.id, cwd: d, updated: 0 }, {
        tm: async a => { typed.push(a[0]); return { stdout: '' }; }, reg: async () => new Map([[h.id, 'cc-00000015']]), nap: async () => {}
    }).catch(() => {}); // the pane checks that follow need real captures; it only matters that it went the tmux way
    assert.ok(typed.includes('has-session') && !begun.some(b => b[1] === 'hello'));

    await closeHelper(d, h.id, {}, { tm: async () => {}, git: async () => ({ stdout: '' }), stop: async id => { stopped.push(id); }, now: 2000 });
    assert.deepEqual(stopped, [uuid(21)], 'closing stops the child');

    // a start that fails (no claude) gives the fresh worktree back
    helpers.clear();
    gitCalls.length = 0;
    await assert.rejects(startHelper(d, parent, { brief: 'x', title: 'T' }, { ...opts, begin: () => { throw new Error('spawn failed'); } }), /spawn failed/);
    assert.ok(gitCalls.some(a => a.includes('worktree') && a.includes('remove')) && !helpers.size);
    rmSync(d, { recursive: true, force: true });
    console.log('ok stream helpers');
}

// a restart (ship) must not interrupt a helper: its claude runs detached and outlives the server, which lets go of it at shutdown;
// the next start adopts it with the state saved for it (an open turn, a pending question) and reads on. Only a recorded helper
// whose claude died meanwhile is resumed with a message to carry on. A finished or closed one is not.
{
    delete process.env.HOMEBASE_HELPER_DRIVER;
    const d = mkdtempSync(join(tmpdir(), 'hb-stream-r-'));
    process.env.HOMEBASE_DIR = d;
    process.env.HOMEBASE_CLAUDE_BIN = FAKE;
    const log = join(d, 'fake.log');
    const lines = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : []);
    const opts = { spawn: (shell, args, o) => spawn(process.execPath, [FAKE, args.join(' ')], { ...o, cwd: d, env: { ...process.env, FAKE_LOG: log } }), tm: noTmux };
    const mk = n => ({ id: uuid(n), model: 'sonnet', title: `T${n}`, cwd: d, slug: `s${n}` });
    const [busy, done, closed, asks] = [mk(31), mk(32), mk(33), mk(34)];
    closed.closedAt = 1;
    helpers.clear();
    [busy, done, closed, asks].forEach(h => helpers.set(h.id, h));
    const pidOf = id => lines().findLast(l => l.args?.some(a => a.includes(id))).pid;
    const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

    // busy: mid-turn ("sleep" never ends by itself); done: its turn finished; asks: waits on a question; closed: recorded by an old crash
    startChild(busy, 'sleep', opts);
    startChild(done, 'quick', opts);
    startChild(asks, 'question', opts);
    await until(() => view(done.id)?.state === 'idle' && view(busy.id)?.state === 'working' && view(asks.id)?.state === 'asking', 'one finished, one mid-turn, one asking');
    assert.deepEqual(openTurns().sort(), [busy.id, asks.id].sort(), 'recorded when the turn starts, cleared on its result');
    writeFileSync(join(d, 'open-turns.json'), JSON.stringify([busy.id, asks.id, closed.id, uuid(99)]));

    // a shutdown lets go of every child without touching it; a send meanwhile is refused as 503 (the sender tries the new server)
    const pids = [busy, done, asks].map(h => pidOf(h.id));
    await shutdown();
    await assert.rejects(send(busy, 'landed, carry on', opts), e => e.status === 503, 'refused until this server is gone');
    assert.deepEqual([view(busy.id), view(done.id), view(asks.id)], [null, null, null]);
    await nap(300);
    assert.ok(pids.every(alive), 'every claude still runs');
    assert.ok(!lines().some(l => l.type === 'control_request' && l.request.subtype === 'interrupt'), 'none interrupted');

    // the next start adopts all three where they were: the same processes, no resume, no carry-on message
    const launched = lines().filter(l => l.args).length;
    assert.deepEqual(await resumeOpen(opts), [], 'nothing resumed');
    assert.deepEqual([view(busy.id)?.state, view(done.id)?.state, view(asks.id)?.state], ['working', 'idle', 'asking']);
    assert.equal(view(asks.id).question.question, 'Which colour?', 'the pending question came along');
    assert.equal(lines().filter(l => l.args).length, launched, 'no claude started');
    assert.deepEqual(openTurns().sort(), [busy.id, asks.id].sort(), 'the closed and unknown ones dropped from the record');
    // and they go on: a send reaches the same claude, an answer too, the open turn ends
    await send(done, 'after the reload', opts);
    await until(() => lines().some(l => l.type === 'user' && l.message.content === 'after the reload'), 'a send to an adopted child');
    answer(asks, 0, 'Red');
    answer(asks, 0, 'S');
    await until(() => view(asks.id)?.state === 'idle', 'the adopted question answered');
    await interrupt(busy);
    await until(() => view(busy.id)?.state === 'idle', 'the adopted turn ended');
    assert.deepEqual(openTurns(), [], 'cleared once the turns ended');
    assert.ok(!lines().some(l => l.type === 'user' && l.message.content === RESUMED));

    // one whose claude died while no server ran (the Mac rebooted) is resumed with the carry-on message
    await send(busy, 'sleep', opts);
    await until(() => view(busy.id)?.state === 'working', 'a new long turn');
    await shutdown();
    process.kill(-pidOf(busy.id), 'SIGKILL');
    await until(() => !alive(pidOf(busy.id)), 'its claude gone');
    const before = lines().length;
    assert.deepEqual(await resumeOpen(opts), [busy.id]);
    await until(() => view(busy.id)?.state === 'idle', 'the resumed turn');
    const after = lines().slice(before);
    assert.match(after.find(l => l.args).args[0], new RegExp(`--resume ${busy.id}`));
    assert.equal(after.find(l => l.type === 'user').message.content, RESUMED);
    assert.deepEqual(openTurns(), [], 'cleared once the resumed turn ended');
    assert.deepEqual(await resumeOpen(opts), [], 'nothing to resume twice');
    assert.equal(view(done.id)?.state, 'idle', 'the others adopted again');

    // stop ends the claude itself, and its files: nothing left to adopt
    await Promise.all([busy, done, asks].map(h => stop(h.id)));
    assert.ok([busy, done, asks].every(h => !alive(pidOf(h.id))), 'stopped claudes are gone');
    _forget();
    assert.deepEqual(await resumeOpen(opts), []);
    assert.equal(view(done.id), null);

    // a child that never starts (its folder is gone): Node fires 'error' and 'close' but no 'exit'; it must not stay registered
    // as working, swallowing sends, nor hang stop(); the send that started it fails (the message went nowhere) and records no turn
    const gone = { id: uuid(42), model: 'sonnet', title: 'Gone', cwd: join(d, 'no-such-folder'), slug: 'g' };
    helpers.set(gone.id, gone);
    await assert.rejects(send(gone, 'hello', { spawn: (shell, args, o) => spawn(process.execPath, [FAKE], o), tm: noTmux }), e => e.status === 502 && /not delivered/.test(e.message));
    assert.ok(!openTurns().includes(gone.id), 'no turn recorded for a child that died');
    await until(() => view(gone.id) === null, 'the failed child to be dropped');
    assert.equal(await Promise.race([stop(gone.id), nap(1000).then(() => 'hung')]), false);

    // a stream helper with no child can't be asking (a crash left the marker): idle, so it leaves Needs you; one stepped into tmux keeps it
    const stale = () => [{ id: gone.id, status: 'waiting', asking: true, question: 'Push?', asks: 'Push?' }];
    const dead = stale();
    attachState(dead, F());
    assert.deepEqual([dead[0].asking, dead[0].question, dead[0].asks, dead[0].waits, dead[0].state.status], [false, null, null, null, 'waiting']);
    const stepped = stale();
    attachState(stepped, F([`cc-${gone.id.slice(0, 8)}`]));
    assert.deepEqual([stepped[0].asking, stepped[0].waits?.question], [true, 'Push?']);
    // one whose child is gone mid-turn (a restart that did not resume it) is stopped, not working: a send resumes it
    const working = [{ id: gone.id, status: 'working' }];
    attachState(working, F());
    assert.equal(working[0].status, 'stopped');
    // unless a restart recorded its turn open: resuming, so working (never stopped or done meanwhile)
    const resuming = [{ id: gone.id, status: 'idle', lastReply: 'No response requested.' }];
    attachState(resuming, facts([], null, { open: [gone.id] }));
    assert.deepEqual([resuming[0].status, resuming[0].state.done], ['working', false]);
    // the open chat's pane reads the row's state: no question, nothing working, never stuck once the child is gone
    assert.deepEqual(paneState({ ...dead[0], stuck: true }), { asking: null, questions: null, helperAsking: false, working: false, stuck: false, since: null, waits: null });
    assert.deepEqual([paneState(stepped[0]).asking, paneState(stepped[0]).questions], ['Push?', [{ question: 'Push?', options: [] }]]);
    const stopped = [{ id: gone.id, status: 'working', stuck: true }];
    attachState(stopped, F());
    assert.deepEqual([paneState(stopped[0]).working, paneState(stopped[0]).stuck], [false, false]);
    assert.equal(paneState(undefined).working, false, 'an unlisted chat shows nothing');

    // a reload while the last start is still resuming: what it has not resumed yet stays recorded for the next server
    const [r1, r2] = [mk(35), mk(36)];
    [r1, r2].forEach(h => helpers.set(h.id, h));
    writeFileSync(join(d, 'open-turns.json'), JSON.stringify([r1.id, r2.id]));
    let ending2;
    const reloading = { ...opts, tm: async () => { ending2 ??= shutdown(); throw new Error('no such session'); } };
    assert.deepEqual(await resumeOpen(reloading), []);
    await ending2;
    assert.equal(view(r1.id), null, 'no child started once the shutdown began');
    assert.deepEqual(openTurns(), [r1.id, r2.id]);
    await resumeOpen(opts).then(ids => assert.deepEqual(ids, [r1.id, r2.id], 'the next start resumes both'));
    await Promise.all([r1, r2].map(h => stop(h.id)));
    delete process.env.HOMEBASE_CLAUDE_BIN;
    rmSync(d, { recursive: true, force: true });
    console.log('ok stream restart');
}

// Idle main chats (server/idle.mjs): which ones close, the never-close cases, and the resume on open. Fake tmux only.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { nearestFolder } from '../../server/tmux.mjs';
import { idleDecisions, closeIdleChats, closeChat, reopenChat, takeResumed, loadIdleClosed, isIdleClosed, IDLE_CHAT_MS } from '../../server/idle.mjs';
import { markViewed } from '../../server/liveness.mjs';
import { helpers } from '../../server/tmux.mjs';
import { now as T } from './helpers.mjs';

const uuid = n => `${String(n).padStart(8, '0')}-2222-4333-8444-555555555555`;
const DAY = 864e5, MIN = 60_000;
const t = (n, extra) => ({ name: `cc-${String(n).padStart(8, '0')}`, path: `/x/p${n}`, created: T - 10 * DAY, ...extra });
const s = (n, extra) => ({ id: uuid(n), tmux: `cc-${String(n).padStart(8, '0')}`, status: 'idle', lastActivity: T - 20 * MIN, updated: T - 16 * MIN, items: [], ...extra, state: { status: extra?.status ?? 'idle' } }); // s.state as attachState sets it
const reg = (...ns) => Object.assign(new Map(ns.map(n => [uuid(n), `cc-${String(n).padStart(8, '0')}`])), { busy: new Set(), idle: new Set(), started: new Map(), twice: new Map() });
const ids = out => out.map(d => d.id);

// idle for over the limit: closed, with its tmux and the folder it started in
assert.deepEqual(idleDecisions([s(1)], [t(1)], reg(1), { now: T }), [{ id: uuid(1), tmux: 'cc-00000001', cwd: '/x/p1', why: 'idle for 15 min' }]);
assert.deepEqual(ids(idleDecisions([s(1, { lastActivity: T - IDLE_CHAT_MS + 60_000 })], [t(1)], reg(1), { now: T })), [], 'not idle long enough');
assert.deepEqual(ids(idleDecisions([s(1, { lastActivity: null, updated: T - 20 * MIN })], [t(1)], reg(1), { now: T })), [uuid(1)], 'no activity in the tail: its mtime');

// a main chat stopped mid-turn (died: stuck, silent) is not asking the user: it is idle, and closing it ends its Needs you row
assert.deepEqual(ids(idleDecisions([s(1, { died: true, diedId: 'x', status: 'idle' })], [t(1)], reg(1), { now: T })), [uuid(1)]);

// never closed
const never = (why, list, tmuxList = [t(1)], r = reg(1), opts = {}) => assert.deepEqual(ids(idleDecisions(list, tmuxList, r, { now: T, ...opts })), [], why);
never('working', [s(1, { status: 'working' })]);
never('asking', [s(1, { asking: true, waits: { kind: 'question', question: null, options: null } })]);
never('needs you', [s(1, { needsYou: true, waits: { kind: 'reply', question: null, options: null } })]);
never('needs-you report', [s(1, { report: { phase: 'needs-you' } })]);
never('pinned row', [s(1, { items: [{ pinned: true }] })]);
never('registry busy', [s(1)], [t(1)], Object.assign(reg(1), { busy: new Set([uuid(1)]) }));
never('attached in a terminal', [s(1)], [t(1, { attached: true })]);
never('viewed 5 min ago', [s(1)], [t(1)], reg(1), { viewed: new Map([[uuid(1), T - 5 * MIN]]) });
never('written to 5 min ago (a send, button or answer)', [s(1)], [t(1)], reg(1), { sent: new Map([[uuid(1), T - 5 * MIN]]) });
never('resumed recently (tmux new)', [s(1)], [t(1, { created: T - 5 * MIN })]);
never('woke from sleep 5 min ago', [s(1)], [t(1)], reg(1), { awake: T - 5 * MIN });
never('not our tmux', [s(1, { tmux: 'work' })], [{ name: 'work', path: '/x', created: 0 }], Object.assign(new Map([[uuid(1), 'work']]), { busy: new Set() }));
never('no registry', [s(1)], [t(1)], null);
never('nothing loaded yet', [], [t(1)]);
never('no process in it', [s(1)], [t(1)], reg());
helpers.set(uuid(1), { id: uuid(1) });
never('a helper', [s(1)]);
helpers.delete(uuid(1));
// a /clear successor B runs in A's tmux: both have to be idle; the one to resume is B
const cleared = [s(1, { lastActivity: T - 9 * DAY }), s(2, { tmux: 'cc-00000001' })];
const inA = Object.assign(new Map([[uuid(2), 'cc-00000001']]), { busy: new Set() });
assert.deepEqual(ids(idleDecisions(cleared, [t(1)], inA, { now: T })), [uuid(2)]);
never('successor active', [s(1, { lastActivity: T - 9 * DAY }), s(2, { tmux: 'cc-00000001', lastActivity: T - MIN })], [t(1)], inA);
// an unlisted chat (transcript aged out of the listing) in a tmux started long ago is closed too
assert.deepEqual(ids(idleDecisions([s(5)], [t(1)], reg(1), { now: T })), [uuid(1)]);

// close and resume, with a fake tmux and a temp Homebase dir
const dir = mkdtempSync(join(tmpdir(), 'hb-idle-'));
loadIdleClosed(dir);
const calls = [];
let running = new Set(['cc-00000001']);
const tm = async args => {
    calls.push(args);
    if (args[0] === 'has-session' && !running.has(args[2].slice(1))) {
        throw new Error('no session');
    }
    if (args[0] === 'kill-session') {
        running.delete(args[2].slice(1));
    }
};
const closed = await closeIdleChats(dir, [s(1)], [t(1)], reg(1), { now: T, tm, log: () => {} });
assert.deepEqual(closed, [uuid(1)]);
assert.deepEqual(calls, [['kill-session', '-t', '=cc-00000001']]);
assert.ok(isIdleClosed(uuid(1)));
assert.equal(JSON.parse(readFileSync(join(dir, 'idle-closed.json'), 'utf8'))[uuid(1)].cwd, '/x/p1');

// a fresh server reads the registry back; opening the chat resumes it with --resume in the folder it started in, once
loadIdleClosed(dir);
calls.length = 0;
assert.equal(await reopenChat(dir, uuid(1), { tm, exists: () => true }), true);
assert.deepEqual(calls[0], ['has-session', '-t', '=cc-00000001']);
const start = calls[1];
assert.deepEqual(start.slice(0, 6), ['new-session', '-d', '-s', 'cc-00000001', '-c', '/x/p1']);
assert.match(start.at(-1), new RegExp(`--resume ${uuid(1)}`));
assert.ok(!isIdleClosed(uuid(1)));
assert.equal(takeResumed(uuid(1)), true, 'a send right after waits for its prompt');
assert.equal(takeResumed(uuid(1)), false, 'once');
assert.equal(await reopenChat(dir, uuid(1), { tm }), false, 'not closed by Homebase: left alone');
assert.equal(await reopenChat(dir, uuid(9), { tm }), false);

// a gone folder resumes in the worktree's main checkout, else the nearest existing ancestor; none: refused
{
    const has = new Set(['/r', '/r/.claude', '/a']);
    const ex = p => has.has(p);
    assert.equal(nearestFolder('/r/.claude/worktrees/x-1', ex), '/r');
    assert.equal(nearestFolder('/r/.claude/worktrees/x-1/sub', ex), '/r');
    assert.equal(nearestFolder('/a/b/c', ex), '/a');
    assert.equal(nearestFolder('/z/y', ex), null);
    assert.equal(nearestFolder('/r', ex), '/r');
    await closeIdleChats(dir, [s(7)], [t(7, { path: '/r/.claude/worktrees/w' })], reg(7), { now: T, tm, log: () => {} });
    calls.length = 0;
    assert.equal(await reopenChat(dir, uuid(7), { tm, exists: ex }), true);
    assert.deepEqual(calls[1].slice(0, 6), ['new-session', '-d', '-s', 'cc-00000007', '-c', '/r']);
}

// a chat a send already resumed is not started twice
await closeIdleChats(dir, [s(3)], [t(3)], reg(3), { now: T, tm, log: () => {} });
running.add('cc-00000003');
calls.length = 0;
assert.equal(await reopenChat(dir, uuid(3), { tm, exists: () => true }), false);
assert.deepEqual(calls.map(c => c[0]), ['has-session']);
assert.ok(!isIdleClosed(uuid(3)));

// markViewed feeds the default viewed map
markViewed(uuid(4), T - 1000);
assert.deepEqual(ids(idleDecisions([s(4)], [t(4)], reg(4), { now: T })), [], 'just viewed');

// the row's Dismiss: closes at once, idle or not, with the same guards, and not while a page shows it
running = new Set(['cc-00000006']);
calls.length = 0;
const fresh = { lastActivity: T - MIN };
assert.deepEqual(await closeChat(dir, uuid(6), [s(6, fresh)], [t(6)], reg(6), { now: T, tm, log: () => {}, viewed: new Map() }), { id: uuid(6), tmux: 'cc-00000006' });
assert.deepEqual(calls, [['kill-session', '-t', '=cc-00000006']]);
assert.ok(isIdleClosed(uuid(6)), 'resumes on open like an idle-closed one');
const refused = async (msg, list, opts = {}, r = reg(6), tl = [t(6)]) => assert.rejects(closeChat(dir, uuid(6), list, tl, r, { now: T, tm, log: () => {}, viewed: new Map(), ...opts }), e => e.status === 409 && e.message.includes(msg), msg);
await refused('its turn is running', [s(6, { status: 'working' })]);
await refused('it waits on you', [s(6, { needsYou: true, waits: { kind: 'reply', question: null, options: null } })]);
await refused('its row is pinned', [s(6, { items: [{ pinned: true }] })]);
await refused('open on screen', [s(6)], { viewed: new Map([[uuid(6), T - 2000]]) });
await refused('not running', [s(6)], {}, reg(6), []);
helpers.set(uuid(6), { id: uuid(6) });
await refused('a helper', [s(6)]);
helpers.delete(uuid(6));
await assert.rejects(closeChat(dir, uuid(7), [s(6)], [t(6)], reg(6), { now: T, tm }), e => e.status === 404);

console.log('idle-chats ok');

// a re-open that cannot start (no folder) keeps the closed record, so the next write tries again
{
    await closeIdleChats(dir, [s(8)], [t(8)], reg(8), { now: T, tm, log: () => {} });
    const err = console.error;
    console.error = () => {};
    assert.equal(await reopenChat(dir, uuid(8), { tm, exists: () => false }), false);
    console.error = err;
    assert.ok(isIdleClosed(uuid(8)), 'still closed: a later write re-opens it');
    assert.equal(await reopenChat(dir, uuid(8), { tm, exists: () => true }), true);
    assert.ok(!isIdleClosed(uuid(8)));
}

// a new project's chat closed as idle before its first message: the first message starts a fresh Claude in the same cc-new-* tmux
{
    const { sendToNew } = await import('../../server/control.mjs');
    const regIn = (n, tmuxName) => Object.assign(new Map([[uuid(n), tmuxName]]), { busy: new Set(), idle: new Set(), started: new Map(), twice: new Map() });
    const name = 'cc-new-nabbit', id = uuid(10);
    const sent = [];
    let up = new Set();
    const pane = 'Welcome\n❯ \n';
    const fake = async args => {
        sent.push(args);
        if (args[0] === 'has-session') {
            if (!up.has(args[2].slice(1))) {
                throw new Error('no session');
            }
        } else if (args[0] === 'new-session') {
            up.add(args[3]);
        } else if (args[0] === 'capture-pane') {
            return { stdout: pane };
        }
        return { stdout: '' };
    };
    await assert.rejects(sendToNew(name, 'hey', { tm: fake, nap: async () => {}, dir, exists: () => true, transcripts: async () => [] }), e => e.status === 409, 'no idle-closed entry: still refused');

    await closeIdleChats(dir, [s(10)], [t(10, { name, path: '/x/nabbit' })], regIn(10, name), { now: T, tm: async () => {}, log: () => {} });
    assert.ok(isIdleClosed(id));
    sent.length = 0;
    await sendToNew(name, 'hey', { tm: fake, nap: async () => {}, dir, exists: () => true, transcripts: async () => [] });
    const made = sent.find(a => a[0] === 'new-session');
    assert.deepEqual(made.slice(0, 9), ['new-session', '-d', '-s', name, '-x', '200', '-y', '50', '-c']);
    assert.equal(made[9], '/x/nabbit');
    assert.doesNotMatch(made.at(-1), /--resume/, 'no conversation to resume: a fresh Claude');
    assert.ok(sent.some(a => a[0] === 'send-keys' && a.includes('hey')), 'the message is typed');
    assert.ok(!isIdleClosed(id), 'the entry is dropped');
    assert.ok(!JSON.parse(readFileSync(join(dir, 'idle-closed.json'), 'utf8'))[id]);

    // its folder is gone: refused, entry kept
    await closeIdleChats(dir, [s(11)], [t(11, { name: 'cc-new-gone', path: '/x/gone' })], regIn(11, 'cc-new-gone'), { now: T, tm: async () => {}, log: () => {} });
    await assert.rejects(sendToNew('cc-new-gone', 'hey', { tm: fake, nap: async () => {}, dir, exists: () => false, transcripts: async () => [] }), e => e.status === 409);
    assert.ok(isIdleClosed(uuid(11)));

    // a transcript exists for that id: it is resumed (cc-<id8>), not started fresh
    await closeIdleChats(dir, [s(12)], [t(12, { name: 'cc-new-has', path: '/x/has' })], regIn(12, 'cc-new-has'), { now: T, tm: async () => {}, log: () => {} });
    sent.length = 0;
    await sendToNew('cc-new-has', 'hey', { tm: fake, nap: async () => {}, dir, exists: () => true, transcripts: async () => [`${uuid(12)}.jsonl`] });
    const resumedAt = sent.find(a => a[0] === 'new-session');
    assert.equal(resumedAt[3], 'cc-00000012');
    assert.match(resumedAt.at(-1), new RegExp(`--resume ${uuid(12)}`));
    assert.ok(!isIdleClosed(uuid(12)));

    // aged out with a transcript: not "starting"; same name twice: the newest wins, and no transcript-less twin comes back
    const { closedNewList } = await import('../../server/idle.mjs');
    const nm = 'cc-new-assistant', old = uuid(20), cur = uuid(21), blank = uuid(22);
    const mk = (n, at, name = nm) => closeIdleChats(dir, [s(n)], [t(n, { name, path: `/x/${name}`, created: T - 10 * DAY })], regIn(n, name), { now: at, tm: async () => {}, log: () => {} });
    await mk(23, T + 1000, 'cc-new-aged');
    await mk(20, T + 2000);
    await mk(22, T + 3000); // a blank one, older than the newest
    await mk(21, T + 4000);
    const has = new Set([`${old}.jsonl`, `${uuid(23)}.jsonl`]);
    const tr = async () => [...has];
    assert.deepEqual((await closedNewList(tr, () => true)).filter(c => /assistant|aged/.test(c.tmux)).map(c => c.id), [cur], 'the aged-out one with a transcript is not listed; one entry per name, the newest');
    has.add(`${cur}.jsonl`);
    assert.deepEqual((await closedNewList(tr, () => true)).filter(c => /assistant|aged/.test(c.tmux)).map(c => c.id), [], 'newest has a transcript now: nothing starting');
    has.delete(`${cur}.jsonl`);
    await sendToNew(nm, 'hey', { tm: fake, nap: async () => {}, dir, exists: () => true, transcripts: tr });
    assert.ok(!isIdleClosed(cur) && !isIdleClosed(blank), 'the started one and its blank same-name twin are forgotten');
    assert.ok(isIdleClosed(old), 'an older one with a transcript stays');
}

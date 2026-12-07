// The stream driver for work helpers: one `claude -p --input-format stream-json --output-format stream-json` child per helper
// instead of a tmux session (proof and protocol: docs/spike-stream-json.md). Main chats stay on tmux.
//
// A helper uses this driver while HOMEBASE_HELPER_DRIVER is not "tmux" and no tmux session `cc-<id8>` runs for it. Stepping in
// (`homebase helper tmux <id>`, POST /api/helpers/tmux) stops the child, then resumes the session in that tmux; while it runs,
// every send, interrupt and answer goes through tmux as for any chat, and once it is gone the next send resumes the stream child.
// The transcript is the same store either way, so the feed, the board and the reaper read it as before. What this module adds is
// what the transcript can't say in time: an open turn (working), a `result` (idle), a pending permission or AskUserQuestion
// (written as the hook marker, so asking, push and the card work unchanged) and a compaction. Children run detached and outlive
// the server: a reload hands them to the next one (shutdown, adopt) without interrupting a turn.
import { spawn as nodeSpawn, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { writeFileSync, readFileSync, renameSync, rmSync, mkdirSync, openSync, closeSync, readSync, readdirSync, createWriteStream } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { claudeLine, loginShell, quoted, helpers, tmuxName, tmuxSession, withLock, cleanSend, refuseRealClaude, rulesFile, tmux } from './tmux.mjs';
import { RISKY } from './summaries.mjs';

const conflict = msg => Object.assign(new Error(msg), { status: 409 });
// --permission-mode auto: like the user's main chats; without it every command outside the allowlist asks on the board
const FLAGS = '-p --input-format stream-json --output-format stream-json --verbose --permission-prompt-tool stdio --permission-mode auto';
const FREE_FORM = /^type something\.?$/i;

export const streamDriver = () => process.env.HOMEBASE_HELPER_DRIVER !== 'tmux';

// What a line is. Hook output (system/hook_started, hook_response, hook_progress: kilobytes of SessionStart context) and the
// rate-limit and thinking-token lines between events are dropped, as are lines that aren't JSON (a login shell's banner).
const NOISE = new Set(['hook_started', 'hook_response', 'hook_progress']);
export function parseLine(line) {

    let ev;
    try {
        ev = JSON.parse(line);
    } catch {
        return null;
    }
    if (!ev || typeof ev !== 'object' || (ev.type === 'system' && NOISE.has(ev.subtype)) || ev.type === 'rate_limit_event' || ev.type === 'thinking_tokens') {
        return null;
    }

    return ev;
}

// A child's state, as data: turns (user messages sent whose `result` hasn't come; those queued with priority "later" during one
// turn all run together as the next, with one `result`), compacting, pending (can_use_tool requests by request_id, waiting on the user).
export const fresh = () => ({ turns: 0, compacting: false, pending: new Map() });

export function reduce(st, ev) {

    if (ev.type === 'system' && ev.subtype === 'status') {
        st.compacting = ev.status === 'compacting';
    } else if (ev.type === 'system' && ev.subtype === 'compact_boundary') {
        st.compacting = false;
    } else if (ev.type === 'assistant' && !st.turns) {
        // a turn the CLI began itself (a task notification) can end with its own `result` while ours runs on: output after that is a turn
        st.turns = 1;
    } else if (ev.type === 'result') {
        st.turns = Math.min(1, Math.max(0, st.turns - 1)); // what queued meanwhile runs as one turn
        st.compacting = false;
        if (!st.turns) { // nothing is running, so nothing can still wait on the user
            st.pending.clear();
        }
    } else if (ev.type === 'control_request' && ev.request?.subtype === 'can_use_tool') {
        st.pending.set(ev.request_id, { id: ev.request_id, tool: ev.request.tool_name, input: ev.request.input ?? {}, toolUseId: ev.request.tool_use_id ?? null });
    } else if (ev.type === 'control_cancel_request') { // the CLI withdrew a request
        st.pending.delete(ev.request_id);
    }

    return st;
}

// 'asking' (a request waits on the user) > 'compacting' > 'working' (an open turn) > 'idle'
export const stateOf = st => (st.pending.size ? 'asking' : st.compacting ? 'compacting' : st.turns > 0 ? 'working' : 'idle');

// The card for the oldest pending request, in the shape the pane parser gives: { question, options, descriptions, selected, detail?, risky? }.
// An AskUserQuestion is shown one question at a time (answered: those already picked); a tool permission is Yes / No.
export function questionOf(p) {

    if (!p) {
        return null;
    }
    if (p.tool === 'AskUserQuestion') {
        const q = (p.input.questions ?? [])[p.answers?.size ?? 0];
        const opts = (q?.options ?? []).filter(o => o.label);

        return q ? { question: q.question ?? '', options: opts.map(o => o.label), descriptions: opts.map(o => o.description ?? ''), selected: 0 } : null;
    }
    const detail = p.input.command ?? p.input.file_path ?? p.input.url ?? p.input.pattern ?? JSON.stringify(p.input);

    return { question: `Allow ${p.tool}?`, options: ['Yes', 'No'], descriptions: ['', ''], selected: 0, detail: String(detail).slice(0, 4000), risky: RISKY.test(String(detail)) };
}

// The hook marker (hooks/asking.mjs format) for the oldest pending request, so turns.mjs, the card and push see it as before.
const dataDir = () => process.env.HOMEBASE_DIR ?? join(homedir(), '.claude', 'homebase');
const askingDir = () => join(dataDir(), 'asking');

// The helpers with an open turn, as ids in open-turns.json in the Homebase dir: written when a turn starts, cleared on its `result`.
// A restart keeps the children (adopt); one that died meanwhile (the Mac rebooted) is resumed at the next start if it was mid-turn (resumeOpen).
const openFile = () => join(dataDir(), 'open-turns.json');
export function openTurns() {

    try {
        const ids = JSON.parse(readFileSync(openFile(), 'utf8'));

        return Array.isArray(ids) ? ids.filter(x => typeof x === 'string') : [];
    } catch {
        return [];
    }
}
function setOpen(id, on) {

    const ids = openTurns(), has = ids.includes(id);
    if (has === on) {
        return;
    }
    try {
        mkdirSync(dataDir(), { recursive: true, mode: 0o700 });
        writeFileSync(`${openFile()}.tmp`, JSON.stringify(on ? [...ids, id] : ids.filter(x => x !== id)), { mode: 0o600 });
        renameSync(`${openFile()}.tmp`, openFile());
    } catch (e) {
        console.error(`could not write ${openFile()}: ${e.message}`);
    }
}
let closing = false; // from a shutdown until this server is gone (resumeOpen is a new start): sends are refused, not lost

function mark(id, p) {

    const file = join(askingDir(), `${id}.json`);
    try {
        if (!p) {
            rmSync(file, { force: true });
            return;
        }
        mkdirSync(askingDir(), { recursive: true, mode: 0o700 });
        const q = p.tool === 'AskUserQuestion'
            ? { questions: (p.input.questions ?? []).map(x => ({ question: String(x.question ?? ''), options: (x.options ?? []).map(o => String(o.label ?? '')).filter(Boolean) })), toolUseId: p.toolUseId }
            : { permission: `Claude needs your permission to use ${p.tool}` };
        writeFileSync(`${file}.tmp`, JSON.stringify({ ...q, at: new Date().toISOString() }), { mode: 0o600 });
        renameSync(`${file}.tmp`, file);
    } catch {} // the marker is a convenience for the board: never fail the child over it
}

const children = new Map(); // helper id -> { pid, proc (null when adopted), st, pos, buf, stdin, waiters, exited, heard }

// A child outlives the server (a reload, ship, a crash): it runs in its own process group with its stdin a FIFO and its output in
// files, all in streams/ in the Homebase dir (<id>.in, .out, .err, and .json: pid, start, the state and the output offset it holds
// for, saved whenever the state changes). The next server adopts it (adopt) and reads on from that offset.
const streamsDir = () => join(dataDir(), 'streams');
const fileOf = (id, ext) => join(streamsDir(), `${id}.${ext}`);
const sig = st => `${st.turns}|${st.compacting}|${st.pending.size}|${[...st.pending.values()].map(p => p.answers?.size ?? 0)}`;

function save(id, c) {

    try {
        const pending = [...c.st.pending.values()].map(p => ({ ...p, answers: p.answers && [...p.answers] }));
        writeFileSync(`${fileOf(id, 'json')}.tmp`, JSON.stringify({ pid: c.pid, at: c.at, idleAt: c.idleAt ?? 0, pos: c.pos, st: { turns: c.st.turns, compacting: c.st.compacting, pending } }), { mode: 0o600 });
        renameSync(`${fileOf(id, 'json')}.tmp`, fileOf(id, 'json'));
    } catch (e) {
        console.error(`helper ${id.slice(0, 8)}: could not save its state: ${e.message}`);
    }
}
const forgetFiles = id => ['in', 'out', 'err', 'json'].forEach(x => rmSync(fileOf(id, x), { force: true }));
const errOf = id => {
    try {
        return readFileSync(fileOf(id, 'err'), 'utf8').slice(-2000);
    } catch {
        return '';
    }
};

function ingest(id, c, line) {

    if (line.startsWith('{')) { // claude itself speaks (a login shell's banner comes before it)
        c.hear();
    }
    const ev = line.trim() && parseLine(line);
    if (!ev) {
        return;
    }
    const before = c.st.pending.size, was = sig(c.st), idle = !c.st.turns;
    reduce(c.st, ev);
    if (idle && c.st.turns) {
        setOpen(id, true);
    }
    if (ev.type === 'result' && !c.st.turns) {
        c.idleAt = Date.now();
        setOpen(id, false);
    }
    if (ev.type === 'control_response') {
        c.waiters.get(ev.response?.request_id)?.(ev.response);
        c.waiters.delete(ev.response?.request_id);
    }
    if (c.st.pending.size !== before) {
        mark(id, c.st.pending.values().next().value);
    }
    if (sig(c.st) !== was) {
        save(id, c);
    }
}

// Reads what child c wrote since the last read, line by line (c.pos: the end of the last whole line).
function pump(id, c) {

    try {
        c.outFd ??= openSync(fileOf(id, 'out'), 'r');
        const b = Buffer.alloc(1 << 16);
        let n;
        while ((n = readSync(c.outFd, b, 0, b.length, c.pos + c.buf.length)) > 0) {
            c.buf = Buffer.concat([c.buf, b.subarray(0, n)]);
            let i;
            while ((i = c.buf.indexOf(10)) >= 0) {
                const line = c.buf.subarray(0, i).toString('utf8');
                c.buf = c.buf.subarray(i + 1);
                c.pos += i + 1;
                ingest(id, c, line);
            }
        }
    } catch {} // its output file is gone (closed meanwhile): its exit cleans up
}

const alive = pid => {
    try {
        process.kill(pid, 0);
        return true;
    } catch (e) {
        return e.code === 'EPERM';
    }
};
// ponytail: polled every 50 ms; fs.watch would wake sooner but is uneven across platforms
let poller = null;
function poll() {

    for (const [id, c] of children) {
        pump(id, c);
        if (!c.proc && !alive(c.pid)) { // adopted: no 'exit' event, so its pid is watched
            c.finish(null);
        }
    }
}

// Ends the bookkeeping of child c (its process is gone): what it wrote last is read first.
function finished(id, c, code) {

    if (c.detached) { // a shutdown let go of it: the next server owns it now
        c.ended();
        return;
    }
    pump(id, c);
    if (children.get(id) === c) {
        children.delete(id);
        mark(id, null);
    }
    // a child that died by itself (crash, sleep, not on PATH) leaves no turn recorded: nothing resumes it, so it reads as
    // stopped (or idle), never working; a stop keeps the record for resumeOpen
    if (c.st.turns && !c.stopped && !closing) {
        setOpen(id, false);
    }
    if (code && !c.stopped) {
        console.error(`helper ${id.slice(0, 8)}: claude exited with ${code}: ${errOf(id).trim().split('\n').at(-1) ?? ''}`);
    }
    detach(c);
    if (!children.has(id)) { // not when a newer child of this helper already runs
        forgetFiles(id);
    }
    c.ended();
}

// Lets go of child c without touching its process: its files stay for the next server.
function detach(c) {

    c.stdin.destroy();
    if (c.outFd != null) {
        try { closeSync(c.outFd); } catch {}
        c.outFd = null;
    }
}

// Registers a running child: its stdin is the FIFO opened at fd inFd.
function attach(id, { pid, at, inFd, pos = 0, st = fresh(), idleAt = 0, proc = null }) {

    let ended, hear;
    const c = {
        pid, at, proc, st, pos, idleAt, buf: Buffer.alloc(0), outFd: null, waiters: new Map(),
        stdin: createWriteStream(null, { fd: inFd }), exited: new Promise(r => { ended = r; }), heard: new Promise(r => { hear = r; }), hear: () => hear()
    };
    c.ended = ended;
    c.finish = code => finished(id, c, code);
    c.stdin.on('error', () => {}); // a child that exited: its exit cleans up
    children.set(id, c);
    poller ??= setInterval(poll, 50).unref();

    return c;
}

// Starts the child for helper `h` (--session-id on the very first start, --resume for every later one) in its folder, detached
// (its own process group) so a reload never ends it; stdin a FIFO the child itself also holds open read-write, so it never reads
// an end of input when a server goes.
// ponytail: through the user's login shell like the tmux driver, so PATH matches their terminal; `exec env` makes claudeLine's PATH=… prefix a command
function launch(h, { first = false, spawn = nodeSpawn } = {}) {

    refuseRealClaude(['new-session', process.env.HOMEBASE_CLAUDE_BIN ?? 'claude']);
    const extra = ` ${FLAGS} --model ${quoted(h.model)} -n ${quoted(h.title)} ${first ? '--session-id' : '--resume'} ${h.id}`;
    // no TMUX/TMUX_PANE: a server started inside a chat's tmux would make Claude Code register the helper in that chat's tmux,
    // and the chat's sends would then be refused as /clear-ed (control.mjs targetOf)
    const { TMUX, TMUX_PANE, ...env } = process.env;
    mkdirSync(streamsDir(), { recursive: true, mode: 0o700 });
    forgetFiles(h.id);
    execFileSync('mkfifo', ['-m', '600', fileOf(h.id, 'in')]);
    const inFd = openSync(fileOf(h.id, 'in'), 'r+'); // read-write: never blocks on a FIFO
    const out = openSync(fileOf(h.id, 'out'), 'w', 0o600), err = openSync(fileOf(h.id, 'err'), 'w', 0o600);
    let proc;
    try {
        proc = spawn(loginShell(), ['-lic', `exec env ${claudeLine(extra, rulesFile(), { helper: true })}`], { cwd: h.cwd, env, detached: true, stdio: [inFd, out, err] });
    } finally {
        closeSync(out);
        closeSync(err);
    }
    proc.unref?.();
    const c = attach(h.id, { pid: proc.pid, at: Date.now(), inFd, proc });
    // a child that never started (its folder is gone, no shell) gets 'error' and no 'exit': it must not stay registered as working
    proc.on('error', () => {
        if (proc.pid === undefined) {
            c.finish(1);
        }
    });
    proc.once('exit', code => c.finish(code));
    if (proc.pid !== undefined) {
        save(h.id, c);
    }

    return c;
}

const write = (c, o) => c.stdin.write(`${JSON.stringify(o)}\n`);
const userLine = (text, later) => ({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, ...(later && { priority: 'later' }) });

// A control_request to the child; resolves with its control_response (null after ms).
const control = (c, request, ms = 5000) => new Promise(resolve => {
    const request_id = randomUUID();
    const t = setTimeout(() => { c.waiters.delete(request_id); resolve(null); }, ms);
    c.waiters.set(request_id, r => { clearTimeout(t); resolve(r); });
    write(c, { type: 'control_request', request_id, request });
});

const reply = (c, p, response) => {
    c.st.pending.delete(p.id);
    write(c, { type: 'control_response', response: { subtype: 'success', request_id: p.id, response } });
};

/** The state of helper `id`'s child: { state, question, at: its start, idleAt: its last turn's end } or null without a live child (server/liveness.mjs reads it). */
export function view(id) {

    const c = children.get(id);

    return c ? { state: stateOf(c.st), question: questionOf(c.st.pending.values().next().value), at: c.at, idleAt: c.idleAt ?? 0 } : null;
}

/** The helper whose live stream child belongs to tmux name `name` (the card's address for a question), else null. */
export const byTmux = name => [...helpers.values()].find(h => tmuxName(h.id) === name && children.has(h.id)) ?? null;

/** Starts the first child of a new helper with its brief. */
export function startChild(h, brief, opts) {

    const c = launch(h, { first: true, ...opts });
    c.st.turns++;
    setOpen(h.id, true);
    save(h.id, c);
    write(c, userLine(cleanSend(brief)));
}

/**
 * Types `text` to helper `h`. A resumed child when none runs. Mid-turn it is queued (priority "later") for the next turn.
 * typed: the user wrote it, so an open question is declined for it; a button's canned text is refused instead.
 * Only plain messages and /compact: other slash commands need the terminal (step in).
 */
export async function send(h, text, { typed = false, spawn, tm = tmux, bootMs = 30_000 } = {}) {

    const clean = cleanSend(text);
    if (clean.startsWith('/') && !/^\/compact(\s|$)/.test(clean)) {
        throw conflict(`${clean.split(/\s/)[0]} needs the terminal: this helper runs without one. Step in with \`homebase helper tmux ${h.id.slice(0, 8)}\``);
    }

    return withLock(`stream:${h.id}`, async () => {

        const stepped = await tm(['has-session', '-t', `=${tmuxName(h.id)}`]).then(() => true, () => false);
        // checked after that wait: a child started once a shutdown began would escape it and run beside the next server's
        if (closing) { // the child would be ended, or one started here die with this server: the message never reaches Claude
            throw Object.assign(new Error('Homebase is restarting: send again in a few seconds'), { status: 503 });
        }
        if (stepped) {
            throw conflict('This helper was stepped into in tmux: send again');
        }
        const resumed = !children.has(h.id);
        const c = children.get(h.id) ?? launch(h, { spawn });
        const p = c.st.pending.values().next().value;
        if (p && !typed) {
            throw conflict('Claude is asking a question: answer it in the chat first');
        }
        if (p) { // the user wrote something instead of answering
            reply(c, p, { behavior: 'deny', message: 'The user replied in the chat instead of answering.' });
            mark(h.id, c.st.pending.values().next().value);
        }
        const later = c.st.turns > 0 && !clean.startsWith('/');
        c.st.turns++;
        setOpen(h.id, true);
        save(h.id, c);
        write(c, userLine(clean, later));
        // a resumed claude that exits before it says anything (not on PATH, a broken session) took the message with it: fail, never "sent"
        if (resumed && await Promise.race([c.heard.then(() => false), c.exited.then(() => true), sleep(bootMs, false)])) {
            throw Object.assign(new Error(`This helper's claude could not be resumed, the message was not delivered: ${errOf(h.id).trim().split('\n').at(-1) || 'it exited at once'}`), { status: 502 });
        }

        return tmuxName(h.id);
    });
}

/** Esc: interrupts the open turn. Queued messages then run, as in the pane. */
export async function interrupt(h) {

    const c = children.get(h.id);
    if (!c) {
        throw conflict('This helper is not running');
    }
    await control(c, { subtype: 'interrupt' });
}

/**
 * Answers the card of helper `h`: option `index` labelled `label`. A tool permission: 0 allows, 1 denies. An AskUserQuestion with
 * several questions takes one answer per call and sends them together after the last. dismiss: declines it ("Chat about this").
 */
export function answer(h, index, label, { dismiss = false } = {}) {

    const c = children.get(h.id), p = c?.st.pending.values().next().value;
    if (!p) {
        throw conflict('No question is showing any more');
    }
    if (dismiss) {
        reply(c, p, { behavior: 'deny', message: 'The user wants to talk about it in the chat first.' });
    } else {
        const q = questionOf(p);
        if (FREE_FORM.test(label ?? '')) {
            throw Object.assign(new Error('Answer that one in the terminal'), { status: 400 });
        }
        if (!Number.isInteger(index) || q.options[index] !== label) {
            throw conflict('The question changed, check it and try again');
        }
        if (p.tool !== 'AskUserQuestion') {
            reply(c, p, index === 0 ? { behavior: 'allow', updatedInput: p.input } : { behavior: 'deny', message: 'The user declined.' });
        } else {
            (p.answers ??= new Map()).set(q.question, label);
            if (p.answers.size >= p.input.questions.length) {
                reply(c, p, { behavior: 'allow', updatedInput: { ...p.input, answers: Object.fromEntries(p.answers) } });
            }
        }
    }
    mark(h.id, c.st.pending.values().next().value);
    save(h.id, c);
}

/** Ends helper `id`'s child, if any (close, or before stepping into tmux): SIGTERM to its process group (its own shells too), SIGKILL if it stays. */
export async function stop(id, { waitMs = 3000 } = {}) {

    const c = children.get(id);
    if (!c) {
        return false;
    }
    c.stopped = true;
    signal(c, 'SIGTERM');
    const t = setTimeout(() => signal(c, 'SIGKILL'), waitMs); // a close never hangs on one child
    await c.exited;
    clearTimeout(t);

    return true;
}

// ponytail: pid > 1 only, so a test's stand-in process can never signal everything
function signal(c, name) {

    for (const pid of c.pid > 1 ? [-c.pid, c.pid] : []) {
        try {
            process.kill(pid, name);
            return;
        } catch {}
    }
}

/**
 * Steps into helper `h`: its child is stopped (two writers on one session are untested) and the session is resumed in tmux
 * `cc-<id8>` the usual way. Refused while a turn runs or a question waits: Stop or answer it first, so no turn is cut in half.
 * From then on sends go to that tmux, until it is gone.
 */
export async function stepIn(h, { tm = tmux } = {}) {

    return withLock(`stream:${h.id}`, async () => {

        const name = tmuxName(h.id);
        if (await tm(['has-session', '-t', `=${name}`]).then(() => true, () => false)) {
            return name;
        }
        const v = view(h.id);
        if (v && v.state !== 'idle') {
            throw conflict(`This helper is ${v.state === 'asking' ? 'waiting on an answer' : v.state}: wait for it or press Stop, then step in`);
        }
        await stop(h.id);
        await tm(['new-session', '-d', ...tmuxSession(h.id, h.cwd)]);

        return name;
    });
}

// A closed helper has nothing to resume.
export const closeChild = id => stop(id).finally(() => setOpen(id, false));

export const RESUMED = 'Homebase restarted during your turn: check where you were (git status, last output) and carry on.';

// Whether pid is helper id's claude: alive, and its command line names the session (a reused pid doesn't).
function ours(pid, id) {

    try {
        return alive(pid) && execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).includes(id);
    } catch {
        return false;
    }
}

/**
 * At server start: every child the last server left running (streams/*.json) is adopted, its state and output read on from where
 * that server saved them, so a reload never interrupts a turn. A child of a closed or unknown helper is ended. -> the ids adopted.
 */
export function adopt({ isOurs = ours } = {}) {

    let names;
    try {
        names = readdirSync(streamsDir()).filter(n => n.endsWith('.json'));
    } catch {
        return [];
    }
    const done = [];
    for (const id of names.map(n => n.slice(0, -5)).filter(x => !children.has(x))) {
        try {
            const s = JSON.parse(readFileSync(fileOf(id, 'json'), 'utf8')), h = helpers.get(id);
            if (!isOurs(s.pid, id)) {
                forgetFiles(id);
                continue;
            }
            const st = Object.assign(fresh(), { turns: s.st.turns, compacting: s.st.compacting });
            s.st.pending.forEach(p => st.pending.set(p.id, { ...p, answers: p.answers && new Map(p.answers) }));
            const c = attach(id, { pid: s.pid, at: s.at, idleAt: s.idleAt, pos: s.pos, st, inFd: openSync(fileOf(id, 'in'), 'r+') });
            c.hear();
            if (!h || h.closedAt || !streamDriver()) {
                stop(id).finally(() => setOpen(id, false));
                continue;
            }
            mark(id, st.pending.values().next().value ?? null);
            done.push(id);
        } catch (e) {
            console.error(`helper ${id.slice(0, 8)}: its running claude could not be adopted: ${e.message}`);
        }
    }

    return done;
}

/**
 * At server start: running children are adopted (adopt); every other recorded helper that is not closed (its claude died with the
 * Mac or by itself) is resumed (--resume) with RESUMED. One that can't be (closed, unknown, stepped into in tmux, driver off, spawn
 * failed) is dropped from the record. -> the ids resumed.
 */
export async function resumeOpen(opts = {}) {

    closing = false;
    adopt(opts);
    const done = [];
    for (const id of openTurns().filter(x => !children.has(x))) {
        const h = helpers.get(id);
        try {
            if (!h || h.closedAt || !streamDriver()) {
                setOpen(id, false);
                continue;
            }
            await send(h, RESUMED, opts); // records the new turn, which the next result clears
            done.push(id);
        } catch (e) {
            if (closing) { // the next server's turn: a reload came while this one was still resuming
                break;
            }
            setOpen(id, false);
            console.error(`helper ${id.slice(0, 8)}: not resumed after the restart: ${e.message}`);
        }
    }

    return done;
}

/**
 * Before the server exits or is replaced: every child keeps running, its state saved for the next server (adopt), and this one
 * lets go of it. From then on sends are refused (503) so no two servers write to one child.
 */
export async function shutdown() {

    closing = true;
    for (const [id, c] of children) {
        pump(id, c);
        save(id, c);
        c.detached = true;
        detach(c);
    }
    children.clear();
}

/** Test hook: forget every child (without touching processes). */
export const _forget = () => children.clear();

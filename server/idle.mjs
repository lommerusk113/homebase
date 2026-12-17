// Idle main chats: a chat in Homebase's own cc-* tmux (main, manual or review chat; never a helper, helpers.mjs reaps those)
// that did nothing for IDLE_CHAT_MS is closed: its tmux and its claude end, its transcript and row stay. Opening it again
// (GET /api/transcript) only reads; the next write (prepareWrite) resumes it with `claude --resume` where it started. The row's Dismiss closes one at once (closeChat). Which chats Homebase closed is kept in idle-closed.json in the Homebase dir.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { keepAside, saveJson } from './account.mjs';
import { nearestFolder, tmux, tmuxName, tmuxSession, helpers, aliases, withLock, OUR_TMUX, NEW_TMUX } from './tmux.mjs';
import { wakeClock, autoReopen } from './helpers.mjs';
import { viewed, sent, markSent, quietSince } from './liveness.mjs';

export const IDLE_CHAT_MS = 15 * 60_000;
const ID = /^[0-9a-f-]{36}$/;

const closed = new Map(); // chat id -> { at, cwd, tmux }
export const isIdleClosed = id => closed.has(id);

// At server start: the chats Homebase closed and has not resumed yet (a broken file is set aside).
export function loadIdleClosed(dir) {

    closed.clear();
    try {
        for (const [id, c] of Object.entries(JSON.parse(readFileSync(join(dir, 'idle-closed.json'), 'utf8')))) {
            if (ID.test(id) && typeof c?.cwd === 'string') {
                closed.set(id, c);
            }
        }
    } catch (e) {
        if (e.code !== 'ENOENT') {
            keepAside(join(dir, 'idle-closed.json'), e.message, 'idle-closed chats resume only on a send');
        }
    }
}

// A new project's chat Homebase closed (cc-new-<name>): the newest entry of that name, [id, { cwd, ... }] or undefined. Names repeat.
export const closedNew = name => [...closed].filter(([, c]) => c.tmux === name).sort((a, b) => b[1].at - a[1].at)[0];

// The new project chats to keep on the board: the newest per tmux name, its folder there and no transcript of it yet (those with
// one are ordinary chats, listed by their transcript or aged out): [{ id, tmux, cwd }].
export async function closedNewList(transcripts, exists = existsSync) {

    const names = [...new Set([...closed.values()].map(c => c.tmux).filter(n => NEW_TMUX.test(n ?? '')))];
    const out = [];
    for (const [id, c] of names.map(closedNew)) {
        if (exists(c.cwd) && !(await transcripts(c.cwd)).includes(`${id}.jsonl`)) {
            out.push({ id, tmux: c.tmux, cwd: c.cwd });
        }
    }

    return out;
}

// After a chat of that name started again: its entry and every older one of the name that has no transcript are forgotten, so
// none comes back as a ghost.
export async function forgetBlank(dir, name, transcripts) {

    for (const [id, c] of [...closed]) {
        if (c.tmux === name && !(await transcripts(c.cwd)).includes(`${id}.jsonl`)) {
            closed.delete(id);
        }
    }
    await save(dir);
}

const save = dir => saveJson(join(dir, 'idle-closed.json'), Object.fromEntries(closed));

// The claude processes in tmux t (reg: liveSessions(), by the tmux they run in) and every listed chat that maps to it (a /clear
// successor runs in its predecessor's tmux). The one to resume later is the process in it.
function occupants(t, list, reg) {

    const ids = [...reg].filter(([, name]) => name === t.name).map(([id]) => id);

    return { ids, chats: list.filter(s => s.tmux === t.name || ids.includes(s.id)) };
}

// Why a chat in tmux t is never closed, idle or not; null when it may be.
function keptOpen(t, { ids, chats }, reg) {

    const all = [...ids, ...chats.map(s => s.id)];

    return !OUR_TMUX.test(t.name) || !ids.length ? 'no Claude of Homebase runs in it'
        : all.some(id => helpers.has(id)) || chats.some(s => s.parentId) ? 'it is a helper'
            : ids.some(id => reg.busy?.has(id)) || chats.some(s => s.state?.status === 'working') ? 'its turn is running'
                : chats.some(s => s.waits || s.report?.phase === 'needs-you') ? 'it waits on you'
                    : chats.some(s => s.items?.some(i => i.pinned)) ? 'its row is pinned'
                        : t.attached ? 'it is open in a terminal'
                            : null;
}

// Which tmux chats to close as idle, as [{ id, tmux, cwd, why }]. list: polled sessions; tmuxList: liveTmux(); reg: liveSessions().
// Quiet time: since the newest activity of its chats, a page viewing one (the open chat polls its transcript, so it never
// looks idle) or its tmux's start (a chat whose transcript aged out of the listing), and since awake at the earliest (the
// Mac's wake, helpers.mjs wakeClock).
export function idleDecisions(list, tmuxList, reg, { now = Date.now(), awake = 0, viewed: seen = viewed, sent: wrote = sent } = {}) {

    const out = [];
    if (!list.length || !tmuxList.length || !reg) { // nothing loaded yet, or no registry to tell which claude runs where
        return out;
    }
    for (const t of tmuxList) {
        const o = occupants(t, list, reg);
        if (keptOpen(t, o, reg)) {
            continue;
        }
        const last = quietSince([...o.ids, ...o.chats.map(s => s.id)], [t.created, awake, ...o.chats.map(s => s.lastActivity ?? s.updated)], seen, wrote);
        if (now - last > IDLE_CHAT_MS) {
            out.push({ id: o.ids[0], tmux: t.name, cwd: t.path, why: `idle for ${IDLE_CHAT_MS / 60_000} min` });
        }
    }

    return out;
}

// Kills a chat's tmux (its claude ends with it) and notes it for the resume.
async function closeOne(dir, { id, tmux: name, cwd, why }, { now, tm, log }) {

    await withLock(name, () => tm(['kill-session', '-t', `=${name}`]));
    closed.set(id, { at: now, cwd, tmux: name });
    log(`chat ${id.slice(0, 8)} (${name}) closed: ${why}`);
}

// Runs idleDecisions through closeOne; a failed close is logged and tried again next time. Returns the closed ids.
const idleAwake = wakeClock();
export async function closeIdleChats(dir, list, tmuxList, reg, { now = Date.now(), tm = tmux, log = console.log } = {}) {

    const awake = idleAwake(now), done = [];
    for (const d of idleDecisions(list, tmuxList, reg, { now, awake })) {
        try {
            await closeOne(dir, d, { now, tm, log });
            done.push(d.id);
        } catch (e) {
            console.error(`chat ${d.id.slice(0, 8)} (${d.tmux}): could not close: ${e.message}`);
        }
    }
    if (done.length) {
        await save(dir);
    }

    return done;
}

// The row's Dismiss (POST /api/chats/close): closes chat id now, idle or not, with the same never-close guards, and refused
// while a page shows it (viewed within OPEN_MS). It resumes like an idle-closed one. -> { id, tmux }.
export const OPEN_MS = 10_000;
const refuse = (status, msg) => Object.assign(new Error(msg), { status });
export async function closeChat(dir, id, list, tmuxList, reg, { now = Date.now(), tm = tmux, log = console.log, viewed: seen = viewed } = {}) {

    const s = list.find(x => x.id === id);
    if (!ID.test(id ?? '') || !s) {
        throw refuse(404, 'unknown chat');
    }
    const t = tmuxList.find(x => x.name === s.tmux);
    if (!t || !reg) {
        throw refuse(409, 'This chat is not running');
    }
    const o = occupants(t, list, reg);
    const why = keptOpen(t, o, reg) ?? ([...o.ids, ...o.chats.map(c => c.id)].some(x => now - (seen.get(x) ?? 0) < OPEN_MS) ? 'it is open on screen' : null);
    if (why) {
        throw refuse(409, `Not closed: ${why}`);
    }
    await closeOne(dir, { id: o.ids[0], tmux: t.name, cwd: t.path, why: 'dismissed' }, { now, tm, log });
    await save(dir);

    return { id: o.ids[0], tmux: t.name };
}

// A chat reopenChat just started: send() waits for its prompt before typing (control.mjs), as Claude may still be booting.
const resumed = new Set();
export const takeResumed = id => resumed.delete(id);

// Opening a chat Homebase closed resumes it in its own cc-<id8> tmux, in the folder it started in, as a send would
// (control.mjs). Not when something already runs there (a send got there first) or its folder is gone. -> whether it started one.
// ponytail: locks on cc-<id8>; a send racing it on an old cc-new-* alias can hit tmux's "duplicate session" once
export async function reopenChat(dir, id, { tm = tmux, exists = existsSync } = {}) {

    const c = closed.get(id);
    if (!c) {
        return false;
    }
    const name = tmuxName(id);
    const forget = async () => {
        closed.delete(id);
        await save(dir);
    };

    return withLock(name, async () => {

        if (await tm(['has-session', '-t', `=${name}`]).then(() => true, () => false)) {
            await forget(); // a send got there first
            return false;
        }
        const cwd = nearestFolder(c.cwd, exists);
        if (!cwd) {
            console.error(`chat ${id.slice(0, 8)}: not resumed, its folder is gone: ${c.cwd}`);
            return false;
        }
        aliases.delete(id); // its old tmux name (cc-new-*, a /clear predecessor's) is gone
        await tm(['new-session', '-d', ...tmuxSession(id, cwd)]); // not waiting for its prompt: opening the chat stays quick
        await forget(); // only now: a missing folder or a failed start leaves it closed, to re-open on the next write
        resumed.add(id);

        return true;
    });
}

// Resumes a chat that never was Homebase's to close (a transcript past the board's age window) in the folder it ran in, through
// the same path as a closed one. -> whether it started one.
export function resumeOlder(dir, { id, cwd }, now = Date.now(), opts) {

    closed.set(id, { at: now, cwd, tmux: tmuxName(id) });

    return reopenChat(dir, id, opts);
}

// Every write path (send, a question's answer, interrupt, clear, compact, restart, Homebase's own sends, step in) calls this first:
// it re-opens what Homebase closed (a closed helper, its worktree restored; the caller's send or step in starts it; or a main chat
// closed as idle) and notes the write, so the idle closer and the reaper count it as activity before the transcript shows it.
// Reads (GET /api/transcript) never re-open. -> whether it re-opened.
export async function prepareWrite(dir, id) {

    if (!id) {
        return false;
    }
    markSent(id);

    return helpers.has(id)
        ? autoReopen(dir, id, { start: false })
        : reopenChat(dir, id).catch(e => { console.error(`chat resume: ${e.message}`); return false; });
}

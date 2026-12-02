// Idle main chats: a chat in Homebase's own cc-* tmux (main, manual or review chat; never a helper, helpers.mjs reaps those)
// that did nothing for IDLE_CHAT_MS is closed: its tmux and its claude end, its transcript and row stay. Opening it again
// (GET /api/transcript, which only the open chat polls) resumes it with `claude --resume` where it started; a send resumes
// it through control.mjs send() anyway. Which chats Homebase closed is kept in idle-closed.json in the Homebase dir.
import { readFileSync, existsSync } from 'node:fs';
import { writeFile, rename, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { keepAside } from './account.mjs';
import { tmux, tmuxName, tmuxSession, helpers, aliases, withLock, OUR_TMUX } from './tmux.mjs';
import { wakeClock } from './helpers.mjs';

export const IDLE_CHAT_MS = 2 * 864e5;
const ID = /^[0-9a-f-]{36}$/;

const viewed = new Map(); // chat id -> when a page last read its transcript (the open chat polls it, so it never looks idle)
const closed = new Map(); // chat id -> { at, cwd, tmux }
export const markViewed = (id, now = Date.now()) => viewed.set(id, now);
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

let saves = 0;
async function save(dir) {

    const file = join(dir, 'idle-closed.json'), tmp = `${file}.${process.pid}.${++saves}.tmp`;
    await mkdir(dir, { recursive: true });
    await writeFile(tmp, JSON.stringify(Object.fromEntries(closed)), { mode: 0o600 });
    await rename(tmp, file);
}

// Which tmux chats to close, as [{ id, tmux, cwd, why }]. list: polled sessions; tmuxList: liveTmux(); reg: liveSessions()
// (the claude processes, by the tmux they run in). A tmux is judged by every chat that maps to it (a /clear successor runs in
// its predecessor's tmux); the one to resume later is the process in it. A chat whose transcript aged out of the listing counts
// from its tmux's start. Quiet time counts from awake at the earliest (the Mac's wake, see helpers.mjs wakeClock).
export function idleDecisions(list, tmuxList, reg, { now = Date.now(), awake = 0, viewed: seen = viewed } = {}) {

    const out = [];
    if (!list.length || !tmuxList.length || !reg) { // nothing loaded yet, or no registry to tell which claude runs where
        return out;
    }
    for (const t of tmuxList) {
        const ids = [...reg].filter(([, name]) => name === t.name).map(([id]) => id);
        if (!OUR_TMUX.test(t.name) || t.attached || !ids.length || ids.some(id => helpers.has(id) || reg.busy?.has(id))) {
            continue;
        }
        const chats = list.filter(s => s.tmux === t.name || ids.includes(s.id));
        if (chats.some(s => helpers.has(s.id) || s.parentId || s.status === 'working' || s.asking || s.needsYou || s.report?.phase === 'needs-you' || s.items?.some(i => i.pinned))) {
            continue;
        }
        const last = Math.max(t.created ?? 0, awake, ...chats.map(s => s.lastActivity ?? s.updated ?? 0), ...[...ids, ...chats.map(s => s.id)].map(id => seen.get(id) ?? 0));
        if (now - last > IDLE_CHAT_MS) {
            out.push({ id: ids[0], tmux: t.name, cwd: t.path, why: 'idle for 2 days' });
        }
    }

    return out;
}

// Runs idleDecisions: kills each chat's tmux (its claude ends with it) and notes it for the resume. Returns the closed ids.
const idleAwake = wakeClock();
export async function closeIdleChats(dir, list, tmuxList, reg, { now = Date.now(), tm = tmux, log = console.log } = {}) {

    const awake = idleAwake(now), done = [];
    for (const { id, tmux: name, cwd, why } of idleDecisions(list, tmuxList, reg, { now, awake })) {
        try {
            await withLock(name, () => tm(['kill-session', '-t', `=${name}`]));
            closed.set(id, { at: now, cwd, tmux: name });
            done.push(id);
            log(`chat ${id.slice(0, 8)} (${name}) closed: ${why}`);
        } catch (e) {
            console.error(`chat ${id.slice(0, 8)} (${name}): could not close: ${e.message}`);
        }
    }
    if (done.length) {
        await save(dir);
    }

    return done;
}

// Opening a chat Homebase closed resumes it in its own cc-<id8> tmux, in the folder it started in, as a send would
// (control.mjs). Not when something already runs there (a send got there first) or its folder is gone. -> whether it started one.
// ponytail: locks on cc-<id8>; a send racing it on an old cc-new-* alias can hit tmux's "duplicate session" once
export async function reopenChat(dir, id, { tm = tmux, exists = existsSync } = {}) {

    const c = closed.get(id);
    if (!c) {
        return false;
    }
    closed.delete(id);
    await save(dir);
    const name = tmuxName(id);

    return withLock(name, async () => {

        if (await tm(['has-session', '-t', `=${name}`]).then(() => true, () => false)) {
            return false;
        }
        if (!exists(c.cwd)) {
            console.error(`chat ${id.slice(0, 8)}: not resumed, its folder is gone: ${c.cwd}`);
            return false;
        }
        aliases.delete(id); // its old tmux name (cc-new-*, a /clear predecessor's) is gone
        await tm(['new-session', '-d', ...tmuxSession(id, c.cwd)]);
        console.log(`chat ${id.slice(0, 8)} resumed in ${name}`);

        return true;
    });
}

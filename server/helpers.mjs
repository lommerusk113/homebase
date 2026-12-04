// Work helpers as their own chats: `homebase helper start` (bin/homebase.mjs) asks the server to start a separate Claude in
// its own cc-<id8> tmux and, by default, its own worktree on helper/<slug> from the parent chat's HEAD. The registry
// (`helpers` in tmux.mjs, so a resume keeps the rule and model) is kept in helpers.json in the Homebase dir.
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { writeFile, rename, mkdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID, randomBytes } from 'node:crypto';
import { join, basename, dirname } from 'node:path';
import { keepAside } from './account.mjs';
import { slug } from './items.mjs';
import { tmux, tmuxName, tmuxSession, claudeLine, loginShell, quoted, helpers, withLock, MAX_SEND, rulesFile } from './tmux.mjs';
import { trustNewProject } from './startup.mjs';
import { splitTldr } from './summaries.mjs';
import { isIdleClosed, viewedAt } from './idle.mjs'; // circular (idle.mjs imports wakeClock): only called at run time
import { streamDriver, isStream, startChild, closeChild, view as streamView } from './stream.mjs';

const run = promisify(execFile);
const gitRun = (args) => run('git', args, { timeout: 30_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
export const PER_PARENT = 4, TOTAL = 8;
const MAX = 500;
const ID = /^[0-9a-f-]{36}$/;
const REF = /^(?!-)[\w./~^@-]{1,100}$/; // a branch or base ref: no leading dash, so never a git option
const MODEL = /^[\w.-]{1,40}$/;
const TITLE = /^[^\x00-\x1f\x7f]{1,80}$/;

const bad = (status, message, extra) => Object.assign(new Error(message), { status }, extra);
const firstLine = e => (e.stderr || e.message).trim().split('\n')[0]; // what a failed git said
const addFailed = e => { throw bad(409, `git worktree add: ${firstLine(e)}`); };
export const running = () => [...helpers.values()].filter(h => !h.closedAt);
// A closed helper with nothing left to re-open (its work merged or its branch gone: not `kept`) is hidden from the board and `helper list`.
export const isHidden = h => !!h.closedAt && !h.kept;
export const FORGET_MS = 24 * 3600_000;

// Forgets the hidden helpers closed more than a day ago (their transcripts stay); returns their ids.
export async function pruneHelpers(dir, now = Date.now()) {

    const old = [...helpers.values()].filter(h => isHidden(h) && now - h.closedAt > FORGET_MS).map(h => h.id);
    if (old.length) {
        old.forEach(id => helpers.delete(id));
        await save(dir);
    }

    return old;
}

// At server start: what was saved, or nothing when the file is missing or broken (a broken one is set aside).
export function loadHelpers(dir) {

    let saved;
    try {
        saved = JSON.parse(readFileSync(join(dir, 'helpers.json'), 'utf8'));
    } catch (e) {
        if (e.code !== 'ENOENT') {
            keepAside(join(dir, 'helpers.json'), e.message, 'helpers lose their registry');
        }
    }
    helpers.clear();
    for (const h of Array.isArray(saved) ? saved.slice(-MAX) : []) {
        if (ID.test(h?.id ?? '') && ID.test(h.parent ?? '') && typeof h.cwd === 'string' && MODEL.test(h.model ?? '')) {
            helpers.set(h.id, h);
        }
    }
}

let saves = 0;
async function save(dir) {

    const file = join(dir, 'helpers.json'), tmp = `${file}.${process.pid}.${++saves}.tmp`; // own name: an old server mid-reload saves too
    await mkdir(dir, { recursive: true });
    await writeFile(tmp, JSON.stringify([...helpers.values()].slice(-MAX)), { mode: 0o600 });
    await rename(tmp, file);
}

// A helper's parent is its chat's tmux, not its session id: /clear gives the chat a new id in the same tmux, and its helpers stay its own.
// Entries from before parentTmux fall back to the tmux named after the parent's id.
export const parentTmux = h => h.parentTmux ?? tmuxName(h.parent);

// The chat now running in tmux `name`: the newest session there, so a /clear successor, not the chat it cleared.
export const chatIn = (list, name) => list.filter(x => x.tmux === name).sort((a, b) => (b.created ?? 0) - (a.created ?? 0))[0];

// The chat a caller's tmux belongs to: refused outside Homebase's chats and from a helper, so helpers don't start helpers.
export function parentOf(list, name) {

    const s = name ? chatIn(list, name) : null;
    if (!s) {
        throw bad(403, 'run this from a chat Homebase started (its tmux is not one of them)');
    }
    if (helpers.has(s.id)) {
        throw bad(403, 'a helper does not start helpers');
    }

    return s;
}

// A helper by its id, the start of its id (8+), or its slug.
export function findHelper(ref) {

    const r = String(ref ?? '');
    const h = helpers.get(r) ?? (r.length >= 8 && [...helpers.values()].find(x => x.id.startsWith(r))) ?? [...helpers.values()].find(x => x.slug === r);
    if (!h) {
        throw bad(404, `no helper ${r}`);
    }

    return h;
}

// The main checkout of the repo `cwd` is in: the parent of the common git dir. Null outside git or for a bare repo.
async function mainCheckout(git, cwd) {

    const common = await git(['-C', cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir']).then(r => r.stdout.trim(), () => '');

    return basename(common) === '.git' ? dirname(common) : null;
}

// Over the limits for one more open helper under the chat in tmux `name`: 429 with the running list. Closed helpers don't count.
function checkLimits(name) {

    if (running().filter(h => parentTmux(h) === name).length >= PER_PARENT || running().length >= TOTAL) {
        const error = `limit reached (${PER_PARENT} per chat, ${TOTAL} in all): stop a helper first`;
        throw bad(429, error, { body: { error, running: running().map(({ id, parent, title, branch }) => ({ id, parent, title, branch })) } });
    }
}

// Starts a helper for parent session { id, cwd, project } with `brief` as its first message. Over the limits: 429 with the running list.
export async function startHelper(dir, parent, { brief, title, model = 'sonnet', base = null, branch = null, worktree = true, meta = {} },
                                  { tm = tmux, git = gitRun, now = Date.now(), newId = randomUUID, trust = trustNewProject, hex = () => randomBytes(2).toString('hex'), stream = streamDriver(), begin = startChild } = {}) {

    const text = String(brief ?? '').trim();
    if (!text || text.length > MAX_SEND) {
        throw bad(400, 'the brief (stdin) is empty or too long');
    }
    if (!TITLE.test(title ?? '') || !MODEL.test(model) || (base && !REF.test(base)) || (branch && !REF.test(branch))) {
        throw bad(400, 'bad title, model, base or branch');
    }

    // one start at a time, so two can't both pass the limits
    return withLock('helpers:start', async () => {

        checkLimits(parent.tmux);

        const id = newId();
        const s = `${slug(title).slice(0, 40).replace(/-$/, '') || 'helper'}-${hex()}`;
        // the project's main checkout, so a chat that cd'd into a linked worktree doesn't pull its helpers (and their board row) into it
        const main = await mainCheckout(git, parent.cwd);
        let cwd = main ?? parent.cwd, top = null, br = null, from = null;
        if (worktree) {
            top = main ?? (await git(['-C', parent.cwd, 'rev-parse', '--show-toplevel'])).stdout.trim();
            from = base ?? (await git(['-C', parent.cwd, 'rev-parse', 'HEAD'])).stdout.trim();
            br = branch ?? `helper/${s}`;
            cwd = join(top, '.claude', 'worktrees', s);
            await git(['-C', top, 'worktree', 'add', '-b', br, cwd, from]).catch(addFailed);
        }

        const name = tmuxName(id);
        const h = { ...meta, id, parent: parent.id, parentTmux: parent.tmux, project: parent.project ?? null, top, cwd, branch: br, base: from, slug: s, title, model, at: now, closedAt: null };
        try {
            if (stream) { // its own `claude -p` stream-json child (server/stream.mjs), the brief its first message
                begin(h, text);
            } else {
                // --session-id names the chat up front (cc-<id8> is known before its transcript exists); -n is the row title; the brief is the first message
                await tm(['new-session', '-d', '-s', name, '-c', cwd, loginShell(), '-lic',
                    claudeLine(` --model ${quoted(model)} -n ${quoted(title)} --session-id ${id} -- ${quoted(text)}`, rulesFile(), { helper: true })]);
            }
        } catch (e) {
            if (worktree) { // the fresh, empty worktree and branch go again
                await git(['-C', top, 'worktree', 'remove', cwd]).then(() => git(['-C', top, 'branch', '-d', br])).catch(() => {});
            }
            throw e;
        }
        helpers.set(id, h);
        await save(dir);
        if (worktree && !stream) {
            trust(name, cwd).catch(() => {}); // the new worktree's trust dialog; never throws, anything else shows in the chat
        }

        return h;
    });
}

// Closes a helper: its stream child and its tmux (=cc-<id8>, only a registered helper's). Its worktree and branch go only when the
// branch has nothing unmerged (no commits since its base, or merged into the main checkout's HEAD), so a re-open finds them;
// the worktree is removed without --force (changes keep it). Closing a closed helper again tidies what got merged since.
// The transcript and the registry entry stay.
export async function closeHelper(dir, ref, { keepWorktree = false, reason = null } = {}, { tm = tmux, git = gitRun, now = Date.now(), stop = closeChild, exists = existsSync } = {}) {

    const h = findHelper(ref);
    const out = { id: h.id, worktree: null, branch: null };
    await stop(h.id).catch(() => {}); // its stream child, if it has one
    await tm(['kill-session', '-t', `=${tmuxName(h.id)}`]).catch(() => {}); // already gone: claude exited

    if (h.branch && !keepWorktree) {
        const empty = await git(['-C', h.top, 'rev-list', '--count', `${h.base}..${h.branch}`]).then(r => Number(r.stdout.trim()) === 0, () => false);
        const merged = empty || await git(['-C', h.top, 'merge-base', '--is-ancestor', h.branch, 'HEAD']).then(() => true, () => false);
        // both checks also fail for a branch that is already gone (merged and cleaned up elsewhere): say so, not "unmerged"
        const there = merged || await git(['-C', h.top, 'rev-parse', '--verify', '--quiet', `refs/heads/${h.branch}`]).then(() => true, () => false);
        if (!there) {
            out.worktree = exists(h.cwd) ? 'kept' : 'gone';
            out.branch = 'gone';
        } else if (!merged) {
            out.worktree = 'kept: unmerged commits';
            out.branch = 'kept: not merged';
        } else {
            try {
                await git(['-C', h.top, 'worktree', 'remove', h.cwd]);
                out.worktree = 'removed';
                await git(['-C', h.top, 'branch', '-D', h.branch]); // -D: checked above, -d refuses an empty branch off another base
                out.branch = 'deleted';
            } catch (e) {
                out.worktree ??= `kept: ${firstLine(e)}`;
                out.branch = 'kept';
            }
        }
    } else if (h.branch) {
        out.worktree = 'kept';
        out.branch = 'kept';
    }

    h.closedAt ??= now;
    h.closedReason ??= reason ?? 'closed on request';
    h.kept = out.worktree?.startsWith('kept') ? out.worktree : null;
    await save(dir);

    return out;
}

// Re-opens a closed helper: open again (limits apply), its worktree added back when it was removed (on its branch, or a new one
// from the main checkout's HEAD when that went too). start: resume it in its tmux now (tmux driver); the stream driver, and a send
// (control.mjs starts the tmux and waits for its prompt), resume it on the next message.
export async function reopenHelper(dir, ref, { tm = tmux, git = gitRun, exists = existsSync, start = true } = {}) {

    const h = findHelper(ref);
    if (!h.closedAt) {
        return h;
    }

    return withLock('helpers:start', async () => {

        checkLimits(parentTmux(h));
        if (h.branch && !exists(h.cwd)) {
            await git(['-C', h.top, 'worktree', 'prune']).catch(() => {}); // a folder deleted by hand stays registered, and add refuses its path
            await git(['-C', h.top, 'worktree', 'add', h.cwd, h.branch])
                .catch(() => git(['-C', h.top, 'worktree', 'add', '-b', h.branch, h.cwd, ...(h.base ? [h.base] : [])])) // a deleted branch starts again from its base
                .catch(addFailed);
        }
        Object.assign(h, { closedAt: null, closedReason: null, kept: null, reportRead: null, reopenedAt: Date.now() });
        if (start && !streamDriver()) {
            await tm(['new-session', '-d', ...tmuxSession(h.id, h.cwd)]);
        }
        await save(dir);

        return h;
    });
}

// Use of a closed helper (its row or chat opened, a message to it) re-opens it by itself; a removed worktree is added back.
// start: false for a send (control.mjs starts the session and waits for its prompt). -> whether it re-opened.
export async function autoReopen(dir, id, opts = {}) {

    const h = helpers.get(id);
    if (!h?.closedAt) {
        return false;
    }
    await reopenHelper(dir, id, opts).catch(e => console.error(`helper ${id.slice(0, 8)} not re-opened: ${e.message}`));

    return !h.closedAt;
}

// What `homebase helper read/list/wait` show: the entry plus its chat's state. live: the names of running tmux sessions.
// done: its turn ended (or it closed or exited) and it neither asks nor waits on the user, so a `wait` on it returns.
// A stream helper has no tmux and is alive until closed (a missing child is resumed by the next send). A tmux missing within START_MS of the start is the 2 s live-tmux cache not having it yet: starting, not exited.
export const START_MS = 15_000;
export function helperView(h, list, live, now = Date.now()) {

    const s = list.find(x => x.id === h.id);
    const status = h.closedAt ? 'closed' : !live.has(tmuxName(h.id)) && !isStream(h, live) ? (now - h.at < START_MS ? 'starting' : 'exited') : !s ? 'starting'
        : s.asking ? 'asking' : s.needsYou ? 'needs you' : s.status;

    return {
        ...h, status, done: ['closed', 'exited', 'idle', 'waiting', 'stopped'].includes(status),
        topic: s?.topic ?? null, now: s?.now ?? null, step: s?.step ?? null, question: s?.question ?? null,
        tldr: splitTldr(s?.lastReply ?? '').tldr, reply: s?.lastReply ?? null, replyAt: s?.lastReplyAt ?? null, lastActivity: s?.lastActivity ?? null
    };
}

// helperView for `homebase helper read/wait`: a finished turn's reply counts as delivered, so the reaper may close the helper.
export function readHelper(h, list, live, now = Date.now()) {

    const v = helperView(h, list, live, now);
    if (!h.closedAt && ['idle', 'waiting'].includes(v.status) && v.replyAt) {
        h.reportRead = v.replyAt;
    }

    return v;
}

// The reaper's rules, so no dead tmux or worktree lingers: which open registered helpers to close, as [{ id, why }].
// Only registered helpers are ever looked at, never other cc-* chats. live: the names of running tmux sessions.
// awake: since when Homebase has watched without a gap (the Mac's wake); quiet time counts from there at the earliest.
export const PARENT_GONE_MS = 10 * 60_000, IDLE_MS = 30 * 60_000, WAITS_MS = 24 * 3600_000;
export function reapDecisions(registry, list, live, now = Date.now(), awake = 0) {

    const out = [];
    // Nothing loaded yet (just after a server start, or tmux/sessions failed to answer): every helper would look gone or idle.
    if (!list.length || !live.size) {
        return out;
    }
    for (const h of registry.values()) {
        if (h.closedAt) {
            continue;
        }
        const v = helperView(h, list, live, now), since = v.lastActivity ?? list.find(x => x.id === h.id)?.updated ?? null; // never h.at: a helper that ran for an hour isn't idle for it
        const quiet = since == null ? 0 : now - Math.max(since, awake, h.reopenedAt ?? 0, viewedAt(h.id)); // re-opened or on screen: not idle
        const parent = chatIn(list, parentTmux(h));
        // a parent closed by Homebase (idle.mjs) is reopenable, not gone: its helpers stay whatever they do
        const parentGone = !live.has(parentTmux(h)) && !isIdleClosed(h.parent) && !isIdleClosed(parent?.id);
        const why = v.status === 'exited' ? 'its claude exited'
            // a parent closed as idle (idle.mjs) looks gone too: a helper waiting on you stays answerable (24 h rule below)
            : parentGone && now - (parent?.lastActivity ?? parent?.updated ?? 0) > PARENT_GONE_MS && !['working', 'starting', 'asking', 'needs you'].includes(v.status) ? 'its parent chat is gone'
                : ['idle', 'waiting'].includes(v.status) && h.reportRead && h.reportRead === v.replyAt && v.replyAt > (h.sentAt ?? 0) ? 'finished: its report was read'
                : ['idle', 'waiting'].includes(v.status) && quiet > IDLE_MS ? 'idle for 30 min'
                    : ['asking', 'needs you'].includes(v.status) && quiet > WAITS_MS ? 'waited on you for 24 h'
                        : null;
        if (why) {
            out.push({ id: h.id, why });
        }
    }

    return out;
}

// Runs the reaper's decisions through closeHelper; a failed close is logged and tried again next time. Returns the closed ids.
// A gap of SLEPT_MS between two runs is the Mac asleep (lid closed): nothing ran or was sent meanwhile, so idleness restarts at the wake.
// state: a stream helper's live state, newer than the polled list, so a helper a send just woke is left alone.
export const SLEPT_MS = 5 * 60_000;
// A clock for a periodic run: called with each run's time, returns since when it ran without a gap of SLEPT_MS (0 until a gap).
export function wakeClock() {

    let last = 0, awake = 0;

    return now => {
        if (last && now - last > SLEPT_MS) {
            awake = now;
        }
        last = now;

        return awake;
    };
}
const reapAwake = wakeClock();
export async function reapHelpers(dir, list, live, now = Date.now(), close = (id, why) => closeHelper(dir, id, { reason: `reaper: ${why}` }, { now }), state = id => streamView(id)?.state) {

    const awake = reapAwake(now);
    const closed = [];
    for (const { id, why } of reapDecisions(helpers, list, live, now, awake)) {
        if (['working', 'asking', 'compacting'].includes(state(id))) {
            continue;
        }
        try {
            await close(id, why);
            closed.push(id);
            console.log(`helper ${id.slice(0, 8)} closed: ${why}`);
        } catch (e) {
            console.error(`helper ${id.slice(0, 8)}: could not close: ${e.message}`);
        }
    }

    await pruneHelpers(dir, now);

    return closed;
}

// What a closed helper's composer says, and a send to it answers.
export const closedNote = h => `Closed — Re-open it from its row to continue${h.branch ? ` on branch ${h.branch}` : ''}`;

// Board nesting: a registered helper's chat gets parentId (left out of the chat list; Back returns to the parent) and helper,
// and its parent gets it as an agent, so the work-item code nests its row as it does a subagent's; the row carries helperSession.
// A closed helper whose transcript aged out has no row. live: the names of running tmux sessions.
export function nestHelpers(list, live, now = Date.now(), registry = helpers) {

    for (const h of registry.values()) {
        const s = list.find(x => x.id === h.id), parent = chatIn(list, parentTmux(h));
        if (s) {
            s.parentId = parent?.id ?? h.parent;
            s.helper = { closed: h.closedAt ? closedNote(h) : null, tmux: tmuxName(h.id), driver: isStream(h, live) ? 'stream' : 'tmux' };
        }
        if (!parent || isHidden(h) || (!s && h.closedAt)) {
            continue;
        }
        const v = helperView(h, list, live, now), running = !v.done;
        // its last turn failed on the API, or its stream child is gone mid-turn (sessions.mjs attachStream): stopped, not finished
        const failed = running || h.closedAt ? null : s?.apiError ?? (v.status === 'stopped' ? { kind: 'interrupted' } : null);
        const { tldr, text: body } = splitTldr(s?.lastReply ?? '');
        const waits = v.status === 'asking' || v.status === 'needs you';
        (parent.agents ??= []).push({
            id: h.id, helperSession: h.id, helperClosed: !!h.closedAt, helperDriver: isStream(h, live) ? 'stream' : 'tmux', description: h.title,
            status: running ? 'running' : failed ? 'stopped' : 'done', stopReason: failed ? (['rate-limit', 'interrupted'].includes(failed.kind) ? failed.kind : 'api-error') : null,
            outcome: running || failed ? null : (tldr || body).split('\n').find(l => l.trim())?.slice(0, 120) ?? null,
            stage: running ? 1 : 4, step: waits ? `Needs you: ${s?.question ?? s?.needsText ?? 'see its chat'}` : s?.step ?? null, stepAt: s?.stepAt ?? null,
            tldr: tldr || null, body, branch: h.branch ?? s?.head ?? null, branches: [...new Set([h.branch, s?.head].filter(Boolean))], prs: (s?.prs ?? []).map(p => p.url),
            worktreePath: h.branch || h.cwd?.includes('/.claude/worktrees/') ? h.cwd : null, files: s?.files ?? [], updated: s?.lastActivity ?? s?.updated ?? h.at, started: h.at
        });
    }
}

// Commits on the helper's branch since its base, for `list`; null without a worktree or once closed.
export const ahead = (h, git = gitRun) => (h.branch && !h.closedAt
    ? git(['-C', h.cwd, 'rev-list', '--count', `${h.base}..HEAD`]).then(r => Number(r.stdout.trim()), () => null)
    : Promise.resolve(null));

// The server's API token in <dir>/token (0600, through a temp file so it is never readable by others), for bin/homebase.mjs.
export function writeToken(dir, token) {

    const file = join(dir, 'token'), tmp = `${file}.${process.pid}.tmp`;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    writeFileSync(tmp, token, { mode: 0o600 });
    renameSync(tmp, file);
}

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
import { asksDecision } from './asks.mjs';
import { streamDriver, startChild, closeChild } from './stream.mjs';
import { liveState, quietSince, sentAt, START_MS, EXITED, STOPPED } from './liveness.mjs'; // circular (liveness.mjs → idle.mjs → wakeClock): only called at run time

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

// The calling chat from its query: parent=<its tmux>, else session=<its id> (the MCP of a chat without tmux, a stream helper),
// followed through /clear to the chat now running, as chatIn does for a tmux.
export function callerChat(list, q) {

    if (q.get('parent')) {
        return chatIn(list, q.get('parent'));
    }
    let id = q.get('session');
    for (let next; id && (next = list.find(x => x.clearedFrom === id));) {
        id = next.id;
    }

    return id ? list.find(x => x.id === id) : undefined;
}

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
    // closed before its process goes: a poll in between would see a helper stopped mid-turn (a "stopped — Continue" row, an
    // auto-continue, a `wait` returning "stopped") instead of one stopped on purpose
    h.closedAt ??= now;
    h.closedReason ??= reason ?? 'closed on request';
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

// A write to a closed helper (idle.mjs prepareWrite: a send, step in) re-opens it by itself; a removed worktree is added back.
// start: false for a send (control.mjs starts the session and waits for its prompt). -> whether it re-opened.
export async function autoReopen(dir, id, opts = {}) {

    const h = helpers.get(id);
    if (!h?.closedAt) {
        return false;
    }
    await reopenHelper(dir, id, opts); // refused (limits, no worktree): the write fails with why

    return !h.closedAt;
}

// What `homebase helper read/list/wait` show: the entry plus its chat's state (server/liveness.mjs chatState). f: liveness facts.
// done: its turn really ended (or it closed or exited) and it neither asks nor waits on the user, so a `wait` on it returns.
export { START_MS };
export function helperView(h, list, f, now = Date.now()) {

    const s = list.find(x => x.id === h.id);
    const st = s?.state ?? liveState(h.id, s ?? null, f, { h, now }); // the row's own state, so board, reaper and notice agree

    return {
        ...h, status: st.status, outcome: st.outcome, done: st.done, why: st.why, driver: st.driver,
        topic: s?.topic ?? null, now: s?.now ?? null, step: s?.step ?? null, question: s?.question ?? null,
        tldr: splitTldr(s?.lastReply ?? '').tldr, reply: s?.lastReply ?? null, replyAt: s?.lastReplyAt ?? null, typedAt: s?.lastTypedAt ?? null, lastActivity: s?.lastActivity ?? null
    };
}

// The question a CLOSED helper's last report leaves to the user (its set_waiting question, else the TLDR or last line that asks), or null.
// Nobody can answer it in the helper's chat: the parent asks it itself (notices.mjs), the board shows it as needs you (nestHelpers).
export function closedAsk(h, v) {

    const said = (v.tldr || v.reply?.split('\n').findLast(l => l.trim()) || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!h.closedAt || !v.replyAt || !['needs-you', 'finished'].includes(v.outcome)) {
        return null;
    }

    return v.question || (v.outcome === 'needs-you' || asksDecision(v.tldr ? `**TLDR:** ${v.tldr}` : v.reply) ? said || 'see its last report' : null);
}

// helperView for `homebase helper read/wait`: a reply that ended a real turn counts as delivered, so the reaper may close the helper.
export function readHelper(h, list, f, now = Date.now()) {

    const v = helperView(h, list, f, now);
    if (!h.closedAt && v.done && v.outcome === 'finished' && v.replyAt) {
        h.reportRead = v.replyAt;
    }

    return v;
}

// The reaper's rules, so no dead tmux or worktree lingers: which open registered helpers to close, as [{ id, why }].
// Only registered helpers are ever looked at, never other cc-* chats. f: liveness facts. A helper closes only on its own state:
// its parent can always be resumed from its transcript, so the parent's liveness never decides a helper's fate.
// awake: since when Homebase has watched without a gap (the Mac's wake); quiet time counts from there at the earliest.
export const IDLE_MS = 30 * 60_000, WAITS_MS = 24 * 3600_000;
export function reapDecisions(registry, list, f, now = Date.now(), awake = 0) {

    const out = [];
    if (!list.length) { // nothing loaded yet (just after a server start, or the listing failed): every helper would look idle
        return out;
    }
    for (const h of registry.values()) {
        if (h.closedAt) {
            continue;
        }
        const v = helperView(h, list, f, now), since = v.lastActivity ?? list.find(x => x.id === h.id)?.updated ?? null; // never h.at: a helper that ran for an hour isn't idle for it
        const quiet = since == null ? 0 : now - quietSince([h.id], [since, awake, h.reopenedAt]); // re-opened or on screen: not idle
        // ponytail: an empty tmux list can be tmux failing to answer, so a tmux helper counts as exited only while some tmux is listed
        const finished = v.outcome === 'finished';
        const why = v.status === 'exited' && f.tmux.size ? EXITED
            : finished && h.reportRead && h.reportRead === v.replyAt && v.replyAt > sentAt(h.id) ? 'finished: its report was read'
                : finished && quiet > IDLE_MS ? 'idle for 30 min'
                    : v.status === 'stopped' && quiet > IDLE_MS ? STOPPED
                        : v.outcome === 'needs-you' && quiet > WAITS_MS ? 'waited on you for 24 h'
                            : null;
        if (why) {
            out.push({ id: h.id, why });
        }
    }

    return out;
}

// Runs the reaper's decisions through closeHelper; a failed close is logged and tried again next time. Returns the closed ids.
// A gap of SLEPT_MS between two runs is the Mac asleep (lid closed): nothing ran or was sent meanwhile, so idleness restarts at the wake.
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
export async function reapHelpers(dir, list, f, now = Date.now(), close = (id, why) => closeHelper(dir, id, { reason: `reaper: ${why}` }, { now })) {

    const awake = reapAwake(now);
    const closed = [];
    for (const { id, why } of reapDecisions(helpers, list, f, now, awake)) {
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

// What a closed helper's composer says (a message re-opens it, idle.mjs prepareWrite), and a send that skipped the re-open answers.
export const closedNote = h => `Closed — a message re-opens it${h.branch ? ` on branch ${h.branch}` : ''}`;

// Board nesting: a registered helper's chat gets parentId (left out of the chat list; Back returns to the parent) and helper,
// and its parent gets it as an agent, so the work-item code nests its row as it does a subagent's; the row carries helperSession.
// A closed helper whose transcript aged out has no row. f: liveness facts.
export function nestHelpers(list, f, now = Date.now(), registry = helpers) {

    for (const h of registry.values()) {
        const s = list.find(x => x.id === h.id), parent = chatIn(list, parentTmux(h)), v = helperView(h, list, f, now);
        if (s) {
            s.parentId = parent?.id ?? h.parent;
            s.helper = { closed: h.closedAt ? closedNote(h) : null, tmux: tmuxName(h.id), driver: v.driver };
        }
        if (!parent || isHidden(h) || (!s && h.closedAt)) {
            continue;
        }
        const running = !v.done;
        // its last turn failed on the API, or its process is gone mid-turn (chatState 'stopped'): stopped, not finished
        const failed = running || h.closedAt ? null : s?.apiError ?? (v.status === 'stopped' ? { kind: 'interrupted' } : null);
        const { tldr, text: body } = splitTldr(s?.lastReply ?? '');
        const waits = v.outcome === 'needs-you', asks = failed || running ? null : closedAsk(h, v); // closed with a question: nobody can answer it there
        (parent.agents ??= []).push({
            id: h.id, helperSession: h.id, helperClosed: !!h.closedAt, helperDriver: v.driver, description: h.title,
            status: running ? 'running' : failed || asks ? 'stopped' : 'done', stopReason: asks ? 'asks' : failed ? (['rate-limit', 'interrupted'].includes(failed.kind) ? failed.kind : 'api-error') : null,
            outcome: running || failed || asks ? null : (tldr || body).split('\n').find(l => l.trim())?.slice(0, 120) ?? null,
            stage: running ? 1 : 4, step: asks ? `Needs you: ${asks}` : waits ? `Needs you: ${s?.question ?? s?.needsText ?? 'see its chat'}` : s?.step ?? null, stepAt: s?.stepAt ?? null,
            tldr: tldr || null, body, branch: h.branch ?? s?.head ?? null, branches: [...new Set([h.branch, s?.head].filter(Boolean))], prs: (s?.prs ?? []).map(p => p.url),
            sha: h.closedAt ? null : s?.sha ?? null, worktreePath: h.branch || h.cwd?.includes('/.claude/worktrees/') ? h.cwd : null, files: s?.files ?? [], updated: s?.lastActivity ?? s?.updated ?? h.at, started: h.at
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

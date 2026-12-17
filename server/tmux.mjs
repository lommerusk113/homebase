// tmux plumbing: the socket override, session names, /clear aliases, and the keystroke steps for a message.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, realpathSync, readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, resolve, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { saverOn, SAVER_RULE } from './saver.mjs';
import { isManual, isFeature, MANUAL_RULE } from './manual.mjs';
import { settingsFlag } from './checks.mjs';

const run = promisify(execFile);

// HOMEBASE_TMUX_SOCKET points every tmux call at a separate server (tmux -L), so tests never touch real sessions.
export const tmuxArgs = (args, socket = process.env.HOMEBASE_TMUX_SOCKET) => (socket ? ['-L', socket, ...args] : args);
// A test run (HOMEBASE_DIR under the OS temp dir) must never start the real claude: it needs HOMEBASE_CLAUDE_BIN (a fake).
const LAUNCHES = new Set(['new-session', 'new-window', 'split-window', 'respawn-pane', 'respawn-window']);
export const refuseRealClaude = (args, { dir = process.env.HOMEBASE_DIR, bin = process.env.HOMEBASE_CLAUDE_BIN } = {}) => {
    if (bin || !dir || !LAUNCHES.has(args[0]) || !args.some(a => /(^|\s)claude\b/.test(a))) {
        return;
    }
    const real = p => { try { return realpathSync(p); } catch { return resolve(p); } };
    const under = [tmpdir(), real(tmpdir())].some(t => [resolve(dir), real(dir)].some(d => d === t || d.startsWith(t + sep)));
    if (under) {
        throw new Error('refusing to start the real claude from a test run (HOMEBASE_DIR is under the temp dir): set HOMEBASE_CLAUDE_BIN to a fake');
    }
};
export const tmux = args => {
    refuseRealClaude(args);

    return run('tmux', tmuxArgs(args), { timeout: 5000 }); // a hung tmux fails instead of freezing the board
};

// Homebase's own rules (homebase-rules.md: how replies and questions fit its UI), added to every Claude it starts or resumes.
// A gitignored homebase-rules.local.md next to it is appended after it, so your own rules survive a git pull and the tracked ones still apply.
const REPO = fileURLToPath(new URL('..', import.meta.url));
export const RULES_FILE = join(REPO, 'homebase-rules.md');
// The rules files that exist, tracked first, local after it; a feature chat (Start feature) gets homebase-rules-feature.md last
export const rulesSources = (dir = REPO, feature = false) => ['homebase-rules.md', 'homebase-rules.local.md', ...(feature ? ['homebase-rules-feature.md'] : [])].map(f => join(dir, f)).filter(f => existsSync(f));
// The one file --append-system-prompt-file gets: the tracked file alone, or both joined into rules-combined.md in the Homebase dir
// (one flag, because a repeated flag may keep only the last). Rewritten only when the text changed.
export const rulesFile = (dir = REPO, out = process.env.HOMEBASE_DIR ?? join(homedir(), '.claude', 'homebase'), feature = false) => {
    const src = rulesSources(dir, feature);
    if (src.length < 2) {
        return src[0] ?? join(dir, 'homebase-rules.md');
    }

    const file = join(out, feature ? 'rules-feature.md' : 'rules-combined.md'), text = src.map(f => readFileSync(f, 'utf8').trimEnd()).join('\n\n') + '\n';
    try {
        if (!existsSync(file) || readFileSync(file, 'utf8') !== text) {
            mkdirSync(out, { recursive: true });
            const tmp = `${file}.${process.pid}.tmp`; // own name: an old server mid-reload writes it too
            writeFileSync(tmp, text);
            renameSync(tmp, file);
        }
    } catch {
        return src[0];
    }

    return file;
};
// Homebase's own bin/ goes first on PATH for every Claude it starts, so `homebase` works in each chat without touching your PATH
export const BIN_DIR = fileURLToPath(new URL('../bin', import.meta.url));
export const quoted = t => `'${t.replace(/'/g, `'\\''`)}'`;
// saver: Token saver on adds its one rule as text (the file flag takes only the rules file)
// manual: a manual-mode chat adds its rule the same way
// checks: --settings is Homebase's own file with the Stop hook that runs the project's checks (server/checks.mjs), never ~/.claude/settings.json
// helper: a work helper Homebase started in its own tmux (server/helpers.mjs) adds HELPER_RULE the same way
// mcp: --mcp-config with Homebase's own MCP (bin/homebase-mcp.mjs: helper_*, set_status, set_waiting), told this server's port and
// dir, and the chat's session id when the line names one (--session-id/--resume) for a caller without tmux
export const claudeLine = (extra = '', rules = rulesFile(), { saver = saverOn(), manual = false, helper = false, checks = settingsFlag(), mcp = true } = {}) => `PATH=${quoted(BIN_DIR)}:$PATH ${process.env.HOMEBASE_CLAUDE_BIN ? quoted(process.env.HOMEBASE_CLAUDE_BIN) : 'claude'}${existsSync(rules) ? ` --append-system-prompt-file ${quoted(rules)}` : ''}${saver ? ` --append-system-prompt ${quoted(SAVER_RULE)}` : ''}${manual ? ` --append-system-prompt ${quoted(MANUAL_RULE)}` : ''}${helper ? ` --append-system-prompt ${quoted(HELPER_RULE)}` : ''}${checks}${mcp ? mcpFlag(extra) : ''}${extra}`;

export const mcpFlag = (extra = '', env = process.env) => {
    const sid = extra.match(/--(?:session-id|resume) ([\w-]+)/)?.[1];
    const vars = { HOMEBASE_PORT: String(env.PORT ?? 4321), HOMEBASE_DIR: env.HOMEBASE_DIR ?? join(homedir(), '.claude', 'homebase'), ...(sid && { HOMEBASE_SESSION_ID: sid }) };

    return ` --mcp-config ${quoted(JSON.stringify({ mcpServers: { homebase: { type: 'stdio', command: process.execPath, args: [join(BIN_DIR, 'homebase-mcp.mjs')], env: vars } } }))}`;
};

export const HELPER_RULE = 'You are a work helper the main chat started in your own chat. Skip the main-chat sections of the Homebase rules and do the work yourself; start no helpers or subagents. Commit on your branch; do not push, merge, open or edit MRs, or restart anything. When you need a decision from the user, ask it yourself in your own chat (AskUserQuestion when there are options): first a brief plain summary of the task and what you have done so far, then the question with your recommended option. Never end your turn with a report that leaves the decision to the main chat. End with a final report of at most 10 lines whose last line is a TLDR. The user may step in and talk to you directly.';
// The helper registry (server/helpers.mjs loads and saves it): session id -> { id, parent, model, ... }. Here so a resume keeps the rule and model.
export const helpers = new Map();

// Your $SHELL; without one the first of zsh, bash and sh that exists (a Linux box may have no zsh)
export const loginShell = (shell = process.env.SHELL, exists = existsSync) => shell || ['/bin/zsh', '/bin/bash'].find(p => exists(p)) || '/bin/sh';
// ponytail: login+interactive shell (zsh and bash both take -lic) so PATH matches your terminal; id is validated, cwd is passed as its own arg
const claudeCmd = id => {
    const h = helpers.get(id);

    return [loginShell(), '-lic', claudeLine(`${h ? ` --model ${quoted(h.model)}` : ''} --resume ${id}`, rulesFile(undefined, undefined, isFeature(id)), { manual: isManual(id), helper: !!h })];
};

// tmux keeps Claude running between messages; `tmux attach -t cc-<id8>` reaches it from any terminal.
export const tmuxName = id => `cc-${id.slice(0, 8)}`;

// /clear starts a new session id in the same process, so the new id keeps the old tmux name.
// In memory only; after a server restart Claude Code's registry (liveSessions) still knows the tmux a live session runs in.
export const aliases = new Map(); // new session id -> { tmux, from }
export const clears = []; // pending { from, tmux, cwd, clearedAt }, until the new transcript shows up
export const CLEAR_WAIT_MS = 60_000;

// reg: liveSessions() (id -> tmux name); its cc-* name wins, as it survives a server restart
export const OUR_TMUX = /^cc-[A-Za-z0-9._-]{1,120}$/;
export const tmuxFor = (id, map = aliases, reg = null) => {
    const t = reg?.get(id);

    return (t && OUR_TMUX.test(t) ? t : null) ?? map.get(id)?.tmux ?? tmuxName(id);
};

// Keystrokes into one tmux session run one action at a time (send, answer, dismiss, interrupt), so two never interleave.
// ponytail: keyed by tmux name; a send that starts a new tmux under another name holds the old name's lock
const locks = new Map();
export function withLock(name, fn) {

    const run = (locks.get(name) ?? Promise.resolve()).then(fn);
    const tail = run.catch(() => {});
    locks.set(name, tail);
    tail.then(() => locks.get(name) === tail && locks.delete(name));

    return run;
}

// The newest transcript in the same cwd created after a /clear (within CLEAR_WAIT_MS): the cleared session's successor.
// ponytail: a session started by hand in the same folder within that minute could be mistaken for it
export function findClearedSuccessor(sessions, { from, cwd, clearedAt }) {

    const hits = sessions.filter(s => s.id !== from && s.cwd === cwd && s.created >= clearedAt && s.created - clearedAt < CLEAR_WAIT_MS);

    return hits.sort((a, b) => b.created - a.created)[0] ?? null;
}
// Sets clearedFrom on each /clear successor: from the aliases, else, after a server restart emptied them, from the registry
// (live: liveSessions()) showing a live session in an ended one's cc-<id8> tmux. The cleared chat's question went with
// the clear, so it no longer needs you; otherwise its row opens a chat that the clear view shows as empty.
// ponytail: after a restart the registry only proves the link to the chain's first chat (the tmux is named after it); the middle
// ones of A → B → C stay unlinked, as nothing durable ties them. Upgrade: read the "SessionStart:clear" line atop each transcript
export function linkClears(sessions, live, map = aliases) {
    for (const s of sessions) {
        const t = live?.get(s.id);
        const from = map.get(s.id)?.from ?? (t && sessions.find(o => o.id !== s.id && o.cwd === s.cwd && !live.has(o.id) && tmuxName(o.id) === t)?.id);
        if (!from) {
            continue;
        }
        s.clearedFrom = from;
        const old = sessions.find(o => o.id === from);
        if (old) {
            Object.assign(old, { needsYou: false, asking: false, asks: null, question: null }); // asks links it to an MR row (askerFor), which would open this empty successor
        }
    }
}
export const tmuxSession = (id, cwd) => ['-s', tmuxName(id), '-c', cwd, ...claudeCmd(id)];
// A new conversation (no --resume) in tmux session `name`
export const freshSession = (name, cwd) => ['-s', name, '-c', cwd, loginShell(), '-lic', claudeLine()];

export const MAX_SEND = 20 * 1024;
export const sleep = ms => new Promise(r => setTimeout(r, ms));

// The text of a message as it is sent: control characters out, trimmed. An empty one is refused, and so are the commands that
// would end or log out the chat's Claude.
export function cleanSend(text) {

    const clean = text.replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').trim();
    if (!clean) {
        throw Object.assign(new Error('empty message'), { status: 400 });
    }
    if (/^\/(exit|quit|login|logout)\b/i.test(clean)) {
        throw Object.assign(new Error(`Homebase doesn't type ${clean.split(/\s/)[0]}: run it in the terminal`), { status: 409 });
    }

    return clean;
}

// tmux argument lists that type `text` into session `name` and submit it. Multi-line text goes in as one
// bracketed paste, since a literal newline would submit the first line on its own.
export function sendSteps(name, text) {

    const clean = cleanSend(text);
    const enter = ['send-keys', '-t', name, 'Enter'];
    // tmux takes an argument's trailing ; as its command separator and drops it; \; there is a literal one
    const arg = clean.replace(/;$/, '\\;');
    if (!clean.includes('\n')) {
        return [['send-keys', '-t', name, '-l', '--', arg], enter];
    }

    return [['set-buffer', '-b', name, '--', arg], ['paste-buffer', '-p', '-d', '-b', name, '-t', name], enter];
}

const LIVE_ELSEWHERE_MS = 2 * 60_000;
export const ELSEWHERE = 'Claude for this chat is running in a terminal outside Homebase. Quit it there (/exit), then send again.';

// A recently written transcript without our tmux session means Claude runs in another terminal; a second one would share the transcript.
export function refuseIfLiveElsewhere(ageMs) {

    if (ageMs < LIVE_ELSEWHERE_MS) {
        throw Object.assign(new Error(ELSEWHERE), { status: 409 });
    }
}

// A new project's Claude runs in cc-new-<name> before it has a transcript, so that name is also a send target.
export const NEW_TMUX = /^cc-new-[A-Za-z0-9][A-Za-z0-9._-]*$/;

let liveCache = { at: 0, list: [] };

// Every tmux session as { name, path, created, attached } (path = its start dir, created in ms, attached: a terminal shows it); [] without a tmux server. Cached for a moment, as every poll asks.
export async function liveTmux(now = Date.now(), list = () => tmux(['list-sessions', '-F', '#{session_name}\t#{session_path}\t#{session_created}\t#{session_attached}'])) {

    if (now - liveCache.at > 2000) {
        const out = await list().then(r => r.stdout, () => '');
        liveCache = { at: now, list: out.split('\n').filter(Boolean).map(l => { const [name, path, created, attached] = l.split('\t'); return { name, path, created: Number(created) * 1000 || 0, attached: Number(attached) > 0 }; }) };
    }

    return liveCache.list;
}

// A session in the start dir of a running cc-new-* tmux session, with no tmux of its own, started after that tmux, is that project's
// chat: remember it (the earliest one, per tmux). "After" keeps an existing folder's older sessions (Open) from being taken for it. Derived on every poll, so it also holds after a server restart.
export function mapNewProjects(sessions, live, map = aliases) {

    const taken = new Set([...map.values()].map(a => a.tmux));
    const names = new Set(live.map(l => l.name));
    for (const { name, path, created = 0 } of live) {
        if (!NEW_TMUX.test(name) || taken.has(name)) {
            continue;
        }
        const own = sessions.filter(s => s.cwd === path && s.created >= created && !names.has(tmuxName(s.id)) && !map.has(s.id)).sort((a, b) => a.created - b.created)[0];
        if (own) {
            map.set(own.id, { tmux: name });
        }
    }
}

// cc-new-* tmux sessions whose folder has no transcript yet: the chats still starting. idle: the ones Homebase closed as idle
// before a first message, [{ id, tmux, cwd }]: a send starts them again (control.mjs sendToNew), so they stay on the board.
export const startingProjects = (sessions, live, idle = []) => [
    ...live.filter(l => NEW_TMUX.test(l.name) && !sessions.some(s => s.cwd === l.path && s.created >= (l.created ?? 0))).map(l => ({ tmux: l.name, path: l.path })),
    ...idle.filter(c => !live.some(l => l.name === c.tmux)).map(c => ({ tmux: c.tmux, path: c.cwd })),
].map(l => ({ tmux: l.tmux, name: l.tmux.slice('cc-new-'.length), dir: l.path }));

// Where a chat whose folder is gone resumes: its worktree's main checkout, else the nearest existing ancestor; null when none exists.
export function nearestFolder(cwd, exists = existsSync) {

    const main = cwd.replace(/\/\.claude\/worktrees\/[^/]+(\/.*)?$/, '');
    for (let d = main; ; d = dirname(d)) {
        if (exists(d)) {
            return d;
        }
        if (dirname(d) === d) {
            return exists(cwd) ? cwd : null;
        }
    }
}

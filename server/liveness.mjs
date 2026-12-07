// The one owner of "is a Claude process running for this chat, and in which state?" (docs/plans/rules-to-code.md G1, G2).
// The raw facts (the tmux list, Claude Code's registry, the stream children, idle-closed.json, the helper registry's closedAt,
// open-turns.json) are read once per listing into `facts`; processOf says which process a chat has, chatState what the chat is
// doing, and quietSince since when it has been quiet. sessions(), the reaper, the idle closer, the board and `homebase helper wait`
// read only these, never the raw facts.
import { helpers, tmuxName, tmuxFor, aliases, liveTmux } from './tmux.mjs';
import { liveSessions } from './entries.mjs';
import { isIdleClosed } from './idle.mjs'; // circular (idle.mjs imports quietSince): only called at run time
import { streamDriver, view as streamView, openTurns } from './stream.mjs';
import { WORKING_MS, TURN_STALE_MS } from './turns.mjs';

// a tmux helper whose tmux isn't listed within START_MS of its start is the 2 s live-tmux cache not having it yet: starting, not exited
export const START_MS = 15_000;
const DONE = new Set(['closed', 'exited', 'idle', 'waiting', 'stopped']);

// chat id -> when a page last read its transcript (the open chat polls it, so it never looks idle)
export const viewed = new Map();
export const markViewed = (id, now = Date.now()) => viewed.set(id, now);
export const viewedAt = id => viewed.get(id) ?? 0;

// chat id -> when a write last went to it (idle.mjs prepareWrite: send, answer, interrupt, clear, compact, restart, Homebase's own
// sends). A message counts as activity from the moment it is typed, not once the transcript shows it.
export const sent = new Map();
export const markSent = (id, now = Date.now()) => sent.set(id, now);
export const sentAt = id => sent.get(id) ?? 0;

// Since when a chat has been quiet: its newest activity, the Mac's wake, a re-open, a page viewing it or a write to it (ids: the
// chat and any id it also ran as). The reaper and the idle closer both count from here.
export const quietSince = (ids, times, seen = viewed, wrote = sent) => Math.max(0, ...times.map(t => t ?? 0), ...ids.flatMap(id => [seen.get(id) ?? 0, wrote.get(id) ?? 0]));

/**
 * One snapshot of the raw facts. tmuxList: liveTmux() ({ name, created }) or plain names; reg: liveSessions() (null: unreadable);
 * child: a stream child's view by helper id; open: the helpers recorded mid-turn (a restart resumes them); now: when it was taken.
 */
export function facts(tmuxList = [], reg = null, { child = streamView, open = openTurns(), idleClosed = isIdleClosed, now = Date.now() } = {}) {

    const tmux = new Map(tmuxList.map(t => (typeof t === 'string' ? [t, { name: t, created: 0 }] : [t.name, t])));

    return { tmux, reg, child, open: new Set(open), idleClosed, now };
}
export const liveFacts = async () => facts(await liveTmux(), await liveSessions());

/**
 * The process of chat `id`: { process: 'running' | 'stepped-in' | 'idle-closed' | 'closed' | 'gone', since: its start in ms or null,
 * closed, busy, idle }. A stream helper runs while its child does (stepped-in: in its own tmux); any other chat while its tmux or a
 * registered process holds it. A main chat with no registry to ask counts as running: its process can't be judged gone.
 * t: its transcript row ({ entrypoint, updated }), so the registry can judge its process closed: a CLI chat the registry doesn't
 * hold once its transcript is quiet for WORKING_MS, a `claude -p`/SDK run (helpers' stream children too, they register late) only
 * once quiet for TURN_STALE_MS. A main chat so judged is 'closed' even while a tmux of its name runs (a /clear successor runs in
 * its predecessor's tmux). closed: that, a helper Homebase closed, or a helper with no process the registry judged so; its open
 * turn is over, its subagents stopped and its report ended. busy: the registry calls it busy; idle: a busy one whose pane shows
 * Claude's prompt (turns.mjs markIdle).
 */
export function processOf(id, f, h = helpers.get(id), t = null) {

    const p = heldBy(id, f, h);
    const quiet = t?.updated ? (f.now ?? Date.now()) - t.updated : 0;
    const judged = !!f.reg && !f.reg.has(id) && quiet > WORKING_MS && (t.entrypoint === 'cli' || (t.entrypoint === 'sdk-cli' && quiet > TURN_STALE_MS));
    const alive = p.process === 'running' || p.process === 'stepped-in';

    return {
        process: !h && judged && p.process !== 'idle-closed' ? 'closed' : p.process,
        since: p.since,
        closed: p.process === 'closed' || (judged && (!h || !alive)),
        busy: !!f.reg?.busy?.has(id),
        idle: !!f.reg?.idle?.has(id)
    };
}

// Which process holds chat `id` by the tmux list, the stream children and the registry alone (processOf adds the transcript's say).
function heldBy(id, f, h) {

    if (h?.closedAt) {
        return { process: 'closed', since: null };
    }
    if (h && streamDriver()) {
        const t = f.tmux.get(tmuxName(id)), c = !t && f.child(id);

        return t ? { process: 'stepped-in', since: t.created || null } : c ? { process: 'running', since: c.at ?? null } : { process: 'gone', since: null };
    }
    if (f.idleClosed(id)) {
        return { process: 'idle-closed', since: null };
    }
    const t = f.tmux.get(h ? tmuxName(id) : tmuxFor(id, aliases, f.reg));
    const since = f.reg?.started?.get(id) || t?.created || null;

    return { process: t || f.reg?.has(id) || (!h && !f.reg) ? 'running' : 'gone', since };
}

/** Whether an ask marker counts: only while the chat's process runs, and only one written since that process started. */
export const markerCounts = (marker, p) => !marker || ((p.process === 'running' || p.process === 'stepped-in') && !(p.since && Date.parse(marker.at) < p.since));

export const EXITED = 'its claude exited', STOPPED = 'its process is gone mid-turn';

// How a chat's turn ended: 'finished' | 'needs-you' | 'stopped' | 'exited', null while it works or when the user closed it.
// A closed helper keeps what it was: the reaper's reason says an exit or stop, else its row says whether it waited on the user.
function outcomeOf(status, h, s) {

    if (status === 'closed') {
        const why = h?.closedReason ?? '';

        return why.includes(EXITED) ? 'exited' : why.includes(STOPPED) ? 'stopped' : why === 'closed on request' ? null : s?.asking || s?.needsYou ? 'needs-you' : s?.lastReplyAt ? 'finished' : null;
    }

    return status === 'idle' || status === 'waiting' ? 'finished' : status === 'asking' || status === 'needs you' ? 'needs-you' : status === 'stopped' || status === 'exited' ? status : null;
}

/**
 * What chat `s` is doing (s: its summarized row, null before it has a transcript), given its process p. Pure.
 * h: its helper entry; child: its stream child's view; open: recorded mid-turn (a restart's resume is under way).
 * -> { status, outcome, done, waits, why, process, driver }. status: 'closed' | 'exited' | 'starting' | 'asking' | 'needs you' | 'working'
 * | 'waiting' | 'idle' | 'stopped'. done: its turn really ended (or it closed or exited) and it doesn't wait on the user, so a
 * `homebase helper wait` returns. waits: null | { kind: 'question' | 'permission' | 'reply', question, options }.
 */
export function chatState(s, p, { h = null, child = null, open = false, now = Date.now() } = {}) {

    const stream = !!h && streamDriver() && p.process !== 'stepped-in';
    const alive = p.process === 'running' || p.process === 'stepped-in';
    let status, why = null;
    if (h && p.process === 'closed') { // a main chat the registry judged closed keeps its transcript's status and what it waits on
        status = 'closed';
        why = h?.closedReason ?? null;
    } else if (h && !stream && p.process === 'gone') {
        status = now - h.at < START_MS ? 'starting' : 'exited';
    } else if (!s) {
        status = 'starting';
    } else {
        let base = s.status;
        if (child) { // the child knows its turn better than the transcript (which `claude -p` writes no turn ends to)
            // a turn that ended after this row was read: its reply isn't in the row yet, so it isn't done until the next listing
            base = child.state === 'working' || child.state === 'compacting' || child.idleAt > (s.listedAt ?? Infinity) ? 'working' : base === 'working' ? 'waiting' : base;
        } else if (stream && open) {
            base = 'working';
            why = 'resumed after a restart';
        } else if (stream && base === 'working') {
            base = 'stopped';
            why = STOPPED;
        }
        status = base !== 'working' && (child?.state === 'asking' || (alive && s.asking)) ? 'asking' : base !== 'working' && s.needsYou ? 'needs you' : base;
    }
    // a message sent to an idle helper that its transcript doesn't show yet: its turn is about to start, the last reply is old
    const wrote = s?.id ? sentAt(s.id) : h ? sentAt(h.id) : 0;
    if (wrote > (s?.lastActivity ?? 0) && now - wrote < START_MS && ['idle', 'waiting', 'needs you'].includes(status)) {
        status = 'starting';
        why = 'a message is on its way';
    }
    const waits = s?.sidechain ? null
        : status === 'asking' ? { kind: s.ask?.kind ?? 'question', question: s.question ?? child?.question?.question ?? null, options: s.ask?.options ?? child?.question?.options ?? null }
            : status === 'needs you' ? { kind: 'reply', question: s.needsText ?? null, options: s.waitOptions ?? null } : null;

    return { status, outcome: outcomeOf(status, h, s), done: DONE.has(status), waits, why, process: p.process, driver: h ? (stream && !h.closedAt ? 'stream' : 'tmux') : null };
}

/** chatState of chat `id` from the facts. */
export function liveState(id, s, f, { h = helpers.get(id), now = Date.now() } = {}) {

    return chatState(s, processOf(id, f, h, s), { h, child: h ? f.child(id) : null, open: f.open.has(id), now });
}

/**
 * What the open chat's pane shows of chat row s (null: not listed): the board's s.state, so the pane and the row never disagree.
 * A question shows only while s.state asks; stuck only while its process runs.
 */
export function paneState(s) {

    const st = s?.state, asking = st?.status === 'asking', w = st?.waits ?? null;
    const alive = st?.process === 'running' || st?.process === 'stepped-in';

    return {
        asking: asking ? s.question ?? w?.question ?? 'Claude asked a question.' : null,
        questions: asking ? s.questions ?? (w?.question ? [{ question: w.question, options: w.options ?? [] }] : null) : null,
        helperAsking: asking && !!s.helperAsking,
        working: st?.status === 'working',
        stuck: !!s?.stuck && alive && st.status !== 'working',
        since: s?.since ?? null,
        waits: w
    };
}

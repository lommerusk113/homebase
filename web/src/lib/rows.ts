// What a board row says about itself: why it needs you, how long it has run, whether it looks stuck.
import { hoursMinutes } from './time.ts';
import { waitsOnYou } from './waiting.ts';

/** Why a row needs you: amber asks, red failed (or died), green ready to merge. */
export type Reason = 'asks' | 'failed' | 'ready' | 'died';

/** A dot's state: why it needs you, else what it does. */
export type DotState = Reason | 'working' | 'review' | 'idle' | 'readonly';

/** A work item's dot: its reason, else blue in Doing, violet in review, grey for the rest. */
export function itemDot(x: WorkItem): DotState {

    return reasonOf(x) ?? (x.column === 'doing' ? 'working' : x.column === 'review' ? 'review' : 'idle');
}

/** A chat (Session) or a work item (WorkItem): null when it doesn't need you. */
export function reasonOf(row: Session | WorkItem): Reason | null {

    if ('column' in row) {
        if (row.column === 'ready') {
            return 'ready';
        }
        if (row.prState?.pipeline?.status === 'failed') {
            return 'failed';
        }

        return row.column === 'needs-you' ? 'asks' : null;
    }
    if (waitsOnYou(row)) {
        return 'asks';
    }

    return row.died ? 'died' : null;
}

const STUCK_MIN = 10;

/** "stuck?" once a working row has been silent ≥10 min (a hint; the server's own died is 30 min); null otherwise. at: its newest output (stepAt, else lastActivity). */
export function stuckHint(at: number | null | undefined, now: number): { hint: string, tip: string } | null {

    const min = at == null ? 0 : Math.floor((now - at) / 60_000);

    return min >= STUCK_MIN ? { hint: 'stuck?', tip: `No output for ${min} min` } : null;
}

/** How long since `since` as "<1m", "12m", "1h20m"; '' without a start. */
export function elapsed(since: number | null | undefined, now: number): string {

    if (since == null) {
        return '';
    }
    const min = Math.max(0, Math.floor((now - since) / 60_000));

    return min < 1 ? '<1m' : hoursMinutes(min);
}

/** The board's sections, top to bottom, and the columns each shows; the rest is Done (finished, merged, closed), behind a button. */
export const SECTIONS = [
    { key: 'needs-you', label: 'Needs you', dot: 'asks', columns: ['needs-you', 'ready'] },
    { key: 'doing', label: 'Claude is working', dot: 'working', columns: ['doing', 'unknown'] },
    { key: 'waiting', label: 'Waiting on others', dot: 'review', columns: ['review'] },
] as const satisfies readonly { key: string, label: string, dot: DotState, columns: readonly Column[] }[];
export type Section = typeof SECTIONS[number]['key'];
export const DONE_COLUMNS: readonly Column[] = ['finished', 'done', 'closed', 'idle'];

/** The dots' legend, as a section heading's tooltip. */
export const LEGEND = 'amber = needs you · blue = working · violet = waiting on review · red = failed · green = ready to merge · grey = idle';

const WORDS: Record<string, string> = {
    running: 'Working', 'chat-working': 'Working', requested: 'Working',
    changes: 'Review comments', failing: 'Pipeline failed', conflict: 'Needs a rebase', draft: 'Draft',
    stopped: 'Stopped', 'api-error': 'Stopped', 'rate-limit': 'Stopped', interrupted: 'Stopped', closed: 'Stopped', silent: 'Stopped',
    merged: 'Merged', abandoned: 'Closed', pipeline: 'Pipeline running', 'needs-reviewer': 'Needs a reviewer',
};

/** The row's state in plain words (Working, Asks a question, Review comments, Pipeline failed, Approved, Review requested), from its state kind. */
export function stateWord(x: WorkItem): string {

    if (x.askedBy) {
        return 'Asks a question';
    }
    const kind = x.state?.kind ?? '';
    if (kind === 'ready') {
        return x.prState?.approved ? 'Approved' : 'Ready to merge';
    }

    return WORDS[kind] ?? (x.column === 'review' ? 'Review requested' : x.stageLabel);
}

/** How many helpers of a main chat are still open: closed ones (kept for unmerged work) stay in the list but don't count. */
export function openHelpers(sessions: Pick<Session, 'parentId' | 'helper'>[], mainId: string): number {

    return sessions.filter(o => o.parentId === mainId && !o.helper?.closed).length;
}

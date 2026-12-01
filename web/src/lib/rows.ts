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

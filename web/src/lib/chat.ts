// What the chat shows about a turn: its status line, the open decision, the folded command runs, the model chip.
import { hoursMinutes, serverNow } from './time.ts';

export const NEEDS_ANSWER = 'Claude needs your answer';

/**
 * Claude's newest reply while the server says the chat waits on the user's decision (d.waits, the board's state), unless
 * already answered. A later user message that starts with one of its options answers it too, even when the transcript didn't
 * pair them (something sat between): else the strip stays and the same answer goes out a second time.
 */
export const openDecision = (d: { items?: ChatItem[]; waits?: Transcript['waits'] } | null | undefined): ChatItem | null => {
    const items = d?.items ?? [], n = items.findLastIndex(x => x.role === 'assistant'), i = items[n];
    const labels = [...(i?.replies ?? []), ...(i?.ask?.options.map(o => o.label) ?? []), ...(d?.waits?.options ?? [])];
    const sent = items.slice(n + 1).some(x => x.role === 'user' && labels.some(l => (x.text ?? '').trim().startsWith(l)));

    // a reply that only ends in a question keeps its chips in the bubble: the strip is for a decision (a Waiting on you block or set_waiting's options)
    return d?.waits?.kind === 'reply' && (i?.waiting || d.waits.options?.length) && !i.answer && !i.error && !sent ? i : null;
};

// Chat status bar: a failed poll wins (never claim "Idle" on data we couldn't fetch), then asking over working
// (Claude waits on you); working counts from the turn start (`since`), else from your last message. Idle says whether
// the chat waits on you (d.waits, the board's state). serverError: the failed poll was Homebase itself failing, not the connection.
export const chatStatus = (d: (Partial<Transcript> & { error?: boolean }) | null, now = serverNow(), s: Pick<Session, 'step'> | null = null, serverError = false) => {
    if (d?.error) {
        return { kind: 'error', text: serverError ? 'Homebase hit an error (see its log) — retrying…' : 'Can’t reach Homebase — reconnecting…' };
    }
    if (d?.asking) {
        return { kind: 'asking', text: 'Claude is asking — see the question above' };
    }
    if (d?.stuck && !d.working) {
        return { kind: 'stuck', text: 'No activity for 30 min — Claude may be stuck' };
    }
    if (!d?.working) {
        return { kind: 'idle', text: d?.waits ? NEEDS_ANSWER : 'Claude is done' };
    }
    const at = d.since ?? Date.parse(d.items?.findLast(i => i.role === 'user' && !i.pending)?.at as string);
    const m = (now - at) / 60000 | 0;

    return { kind: 'working', text: `Working${s?.step ? ` · ${s.step}` : ''}${m > 0 ? ` · ${hoursMinutes(m)}` : ''}` };
};

/** Context window use, as a level for the gauge colour: amber from 80%, red from 90%. */
export const ctxLevel = (p: number): '' | 'warn' | 'hot' => (p >= 90 ? 'hot' : p >= 80 ? 'warn' : '');

// Commands with nothing between them show as one line: the run starting at n, or [] where n is inside one. One with
// a hint (a picker left open) stays its own line, so the hint is never folded away.
export function commandRun(items: ChatItem[], n: number): ChatItem[] {
    const plain = (i?: ChatItem) => i?.role === 'command' && !i.hint;
    if (!plain(items[n])) {
        return [items[n]];
    }
    const end = items.findIndex((i, k) => k > n && !plain(i));

    return plain(items[n - 1]) ? [] : items.slice(n, end < 0 ? items.length : end);
}

/** A transcript model id (claude-opus-5-5) as its family name for the chat's model chip; null for none or <synthetic>. */
export const modelName = (id?: string | null): string | null => {
    const m = /opus|sonnet|haiku|fable/i.exec(id ?? '')?.[0].toLowerCase();

    return m ? m[0].toUpperCase() + m.slice(1) : null;
};

/** A question card's text: its last sentence ending in "?" is the question, the rest is the why. No "?": all of it stays the question. */
export function splitQuestion(text: string): { q: string; why: string } {
    const t = text.trim();
    const ends = [...t.matchAll(/\?[*_`"»)]*(?=\s|$)/g)].at(-1);
    if (!ends) {
        return { q: t, why: '' };
    }
    const end = ends.index + ends[0].length;
    const starts = [...t.slice(0, ends.index).matchAll(/[.!?:][*_`"»)]*\s+|\n\s*/g)].at(-1);
    const start = starts ? starts.index + starts[0].length : 0;

    return { q: t.slice(start, end), why: `${t.slice(0, start)} ${t.slice(end)}`.replace(/\s+/g, ' ').trim() };
}

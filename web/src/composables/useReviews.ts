import { computed, reactive } from 'vue';
import { api } from 'old/core.js';
import { sendText } from 'old/chat.js';
import { oldState } from '@/old';
import { useNotice } from '@/composables/useNotice';
import { reviewChat } from '@/lib/board';

const starting = reactive(new Set<string>()); // urls whose review chat is being started
const sentNow = reactive(new Map<string, string | null>()); // url -> head whose findings were just sent: the row says so before the server does

/** "Review requested": open MRs by someone else that ask the user for a review, in the picked project. */
export function useReviews() {

    const { showError } = useNotice();
    const reviews = computed(() => {
        const { project, reviews = [] } = oldState.value;

        return reviews.filter(r => project === 'all' || r.project.split('/').pop() === project);
    });
    /** Its review chat, or a helper that chat started, is busy: the row says Reviewing… and opens the chat. */
    const reviewing = (r: ReviewRequest) => !!reviewChat(oldState.value.sessions, r);
    /** What the row offers: the server's findings, or "sent" once the chat took the posting prompt (for that head only). Nothing while the chat is busy: it is still reviewing or posting. */
    const findings = (r: ReviewRequest): ReviewFindings | null =>
        reviewing(r) ? null : sentNow.has(r.url) && sentNow.get(r.url) === r.sha ? { kind: 'sent' } : r.findings ?? null;
    const byUrl = computed(() => new Map(reviews.value.map(r => [r.url, r])));

    /** Review: the server starts a chat in the MR's project that reviews it read-only; the view stays where it is and the row says Reviewing…. */
    async function review(r: ReviewRequest) {

        if (starting.has(r.url)) {
            return;
        }
        if (reviewing(r)) { // its chat runs: the row already says Reviewing…
            return;
        }
        starting.add(r.url);
        try {
            const res = await api('/api/reviews/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: r.url }) });
            if (!res.ok) {
                throw new Error(await res.text());
            }
        } catch (e) {
            showError((e as Error).message);
        } finally {
            starting.delete(r.url);
        }
    }

    /** Send findings / Approve: types the fixed prompt into the review chat, then remembers the head as sent. Goes back on error. */
    async function sendFindings(r: ReviewRequest) {

        const f = r.findings;
        if (!f?.message || !f.sessionId || sentNow.has(r.url)) {
            return;
        }
        try {
            if (!await sendText(f.sessionId, f.message, undefined, undefined, true, `findings:${r.url}`)) {
                throw new Error('The review chat did not take the message');
            }
            sentNow.set(r.url, r.sha);
            const res = await api('/api/reviews/sent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: r.url, sha: r.sha }) });
            if (!res.ok) {
                throw new Error(await res.text());
            }
        } catch (e) {
            sentNow.delete(r.url);
            showError((e as Error).message);
        }
    }

    return { reviews, byUrl, starting, review, reviewing, findings, sendFindings, open: (r: ReviewRequest) => window.open(r.url, '_blank', 'noopener') };
}

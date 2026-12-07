import { shallowRef } from 'vue';
import { composer, openDecision } from 'old/core.js';
import { answerNote } from 'old/chat.js';
import { useSend } from './useSend';

/** The reply the strip is about, its question and options (the server's waits when the reply has no Waiting on you block), and what answers it. `key` changes when the strip has to show something new. */
interface Waiting { key: string; sid: string; reply: ChatItem; items: ChatItem[]; question: string; options: { label: string; desc: string }[] }

/** Also read by the feed: the reply the strip answers folds its own options list. */
export const waiting = shallowRef<Waiting | null>(null);

// refreshChat hands over what it found: Claude's newest reply while the server says the chat waits on the user's reply
// (data.waits, the board's state). The ask card takes its place (data.asking).
composer.wait = (s, data, items) => {
    const reply = s && data && !data.asking ? openDecision({ items, waits: data.waits }) : null;
    if (!s || !reply) {
        waiting.value = null;
        return;
    }
    const w = data!.waits!, listed = reply.ask?.options ?? (reply.replies ?? []).map(label => ({ label, desc: '' }));
    const options = w.options?.map(label => listed.find(o => o.label === label) ?? { label, desc: '' }) ?? listed; // listed options only: a plain question is answered in the composer
    const question = reply.ask?.question ?? reply.waiting ?? w.question ?? '';
    waiting.value = { key: JSON.stringify([s.id, reply.at, question, options.map(o => o.label)]), sid: s.id, reply, items, question, options };
};

/** The strip above the composer while a reply waits on the user: its question, what led to it, and its options as chips. */
export function useWait() {

    const { send } = useSend();

    return {
        waiting,
        /** Sends a chip's label as the answer, with a note naming the question when it isn't the newest one; false if it failed. */
        answer(label: string): Promise<boolean> {

            const w = waiting.value!;

            return send(w.sid, label, w.reply.at, answerNote(w.items, w.items.indexOf(w.reply)));
        }
    };
}

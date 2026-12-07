import { computed, ref, shallowRef, watch, type Ref } from 'vue';
import { api } from 'old/core.js';
import { oldState } from '@/old';
import { useNotice } from './useNotice';

interface RowQuestion { question: string; options: string[]; descriptions: string[] }

/** A Needs you row whose headless helper (stream driver, no pane to step into) asks: its pending question as answer buttons,
 *  read and answered through the question card's own route (GET/POST /api/question, server/stream.mjs answer). A chat that
 *  waits by set_waiting (s.waits, kind reply) shows its options the same way; a click sends the option as the user's reply. */
export function useRowQuestion(sid: Readonly<Ref<string | null | undefined>>) {

    const asker = computed(() => {
        const id = sid.value;
        const s = id ? oldState.value.sessions.find(x => x.id === id) : null;

        return s?.asking && s.helper?.driver === 'stream' ? s : null;
    });
    // set_waiting or a reply's Waiting on you options: they come with the session, the answer is a plain message
    const waiting = computed(() => {
        const id = sid.value;
        const s = id && !asker.value ? oldState.value.sessions.find(x => x.id === id) : null;

        return s?.waits?.kind === 'reply' && s.waits.options?.length ? s : null;
    });
    const url = computed(() => asker.value && `/api/question?tmux=${encodeURIComponent(asker.value.tmux ?? `cc-${asker.value.id.slice(0, 8)}`)}`);
    const question = shallowRef<RowQuestion | null>(null);
    const picked = ref<number | null>(null); // the answer on its way: every button is off until the next question is read

    async function read() {

        const w = waiting.value?.waits;
        const r = !w && url.value ? await api(url.value).catch(() => null) : null;
        question.value = w ? { question: w.question ?? '', options: w.options ?? [], descriptions: [] } : r?.ok ? (await r.json()).question : null;
        picked.value = null;
    }
    watch(() => [url.value, asker.value?.question, waiting.value?.waits?.question, waiting.value?.waits?.options?.join('\n')], read, { immediate: true });

    async function answer(n: number) {

        const q = question.value, w = waiting.value;
        if (!q || (!url.value && !w) || picked.value !== null) {
            return;
        }
        picked.value = n;
        // canned: a click never counts as typed; once: a second click or device sends it no more (server.mjs claim)
        const r = w
            ? await api(`/api/send?id=${encodeURIComponent(w.id)}&canned=1&once=${encodeURIComponent(`${w.id}:${w.waits?.question ?? q.options.join('|')}`)}`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: q.options[n] }).catch(() => null)
            : await api(`${url.value}&option=${n}&label=${encodeURIComponent(q.options[n])}`, { method: 'POST' }).catch(() => null);
        if (!r?.ok) {
            useNotice().showError(r ? await r.text() : 'Couldn’t reach Homebase to answer');
        }
        await read();
    }

    return { question, picked, answer };
}

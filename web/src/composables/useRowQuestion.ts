import { computed, ref, shallowRef, watch, type Ref } from 'vue';
import { api } from 'old/core.js';
import { oldState } from '@/old';
import { useNotice } from './useNotice';

interface RowQuestion { question: string; options: string[]; descriptions: string[] }

/** A Needs you row whose headless helper (stream driver, no pane to step into) asks: its pending question as answer buttons,
 *  read and answered through the question card's own route (GET/POST /api/question, server/stream.mjs answer). */
export function useRowQuestion(item: Readonly<Ref<WorkItem>>) {

    const asker = computed(() => {
        const id = item.value.askedBy ?? item.value.helperSession;
        const s = id ? oldState.value.sessions.find(x => x.id === id) : null;

        return s?.asking && s.helper?.driver === 'stream' ? s : null;
    });
    const url = computed(() => asker.value && `/api/question?tmux=${encodeURIComponent(asker.value.tmux ?? `cc-${asker.value.id.slice(0, 8)}`)}`);
    const question = shallowRef<RowQuestion | null>(null);
    const picked = ref<number | null>(null); // the answer on its way: every button is off until the next question is read

    async function read() {

        const r = url.value ? await api(url.value).catch(() => null) : null;
        question.value = r?.ok ? (await r.json()).question : null;
        picked.value = null;
    }
    watch(() => [url.value, asker.value?.question], read, { immediate: true });

    async function answer(n: number) {

        const q = question.value;
        if (!q || !url.value || picked.value !== null) {
            return;
        }
        picked.value = n;
        const r = await api(`${url.value}&option=${n}&label=${encodeURIComponent(q.options[n])}`, { method: 'POST' }).catch(() => null);
        if (!r?.ok) {
            useNotice().showError(r ? await r.text() : 'Couldn’t reach Homebase to answer');
        }
        await read();
    }

    return { question, picked, answer };
}

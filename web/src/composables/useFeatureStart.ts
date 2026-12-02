// Start feature: a new chat in the main chat's folder that grills, plans, then builds (homebase-rules-feature.md); the server sends the title as its first message.
import { ref } from 'vue';
import { api } from 'old/core.js';
import { focusChat, mainSession } from 'old/chat.js';
import { usePanel } from './usePanel';

const title = ref('');
const busy = ref(false);
const err = ref('');

export function useFeatureStart() {

    const panel = usePanel();

    function open() {

        err.value = '';
        panel.open('feature');
    }

    async function start() {

        const main = mainSession();
        if (busy.value || !title.value.trim() || !main) {
            return;
        }

        busy.value = true;
        err.value = '';
        try {
            const r = await api('/api/features/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session: main.id, title: title.value }) });
            if (!r.ok) {
                throw new Error((await r.text()) || `Start failed (${r.status})`);
            }
            const { sessionId } = await r.json();
            title.value = '';
            panel.close();
            if (sessionId) {
                focusChat(sessionId); // ponytail: no id yet (a slow start) means its tab shows up on a later poll
            }
        } catch (e) {
            err.value = e instanceof Error ? e.message : 'Start failed';
        }
        busy.value = false;
    }

    return { title, busy, err, open, start };
}

import { ref } from 'vue';
import { api, hooks } from 'old/core.js';
import { ago } from '@/lib/time';

// The newest chat that aged off the board, for the empty state's "Resume last chat".
const last = ref<LastChat | null>(null);
const busy = ref(false);
const error = ref('');

/** The last chat past the age window (null without one), its age, and Resume, which starts it again in its folder like Open does. */
export function useLastChat() {

    return {
        last, busy, error,
        age: () => (last.value ? ago(last.value.at) : ''),
        load: async () => {
            last.value = await api('/api/last-chat').then(r => (r.ok ? r.json() : null), () => null);
        },
        resume: async () => {
            if (!last.value || busy.value) {
                return;
            }
            busy.value = true;
            error.value = '';
            try {
                const r = await api(`/api/chats/resume?id=${last.value.id}`, { method: 'POST' });
                const d = await r.json().catch(() => null);
                if (!r.ok || !d?.ok) {
                    throw new Error(d?.ok === false ? 'Could not resume: its folder is gone or a chat already runs there' : await r.text());
                }
                hooks.projectCreated?.({ name: d.name, dir: d.dir, sessionId: null, tmux: d.tmux });
            } catch (e) {
                error.value = (e as Error).message;
            }
            busy.value = false;
        }
    };
}

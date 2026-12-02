// Which slide-in is open, app-wide: module-level so every island (header, chat, board) shares it and only one is open at a time.
import { readonly, ref } from 'vue';

export type Panel = 'settings' | 'chats' | 'changes' | 'milestone' | 'done' | 'feature';

const current = ref<Panel | null>(null);

export function usePanel() {

    const open = (p: Panel) => {
        current.value = p;
    };
    const close = () => {
        current.value = null;
    };

    return { current: readonly(current), open, close };
}

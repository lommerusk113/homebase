import { api } from 'old/core.js';
import { renderBoard } from 'old/list.js';
import { oldState } from '@/old';
import { waitsOnYou } from '@/lib/waiting';
import { useNotice } from './useNotice';

/** Dismiss chat on a main or manual chat's rows: ends its Claude and tmux now (server/idle.mjs); its transcript and row stay,
 *  and opening it or sending to it resumes the conversation. A main chat asks first; a manual one doesn't. */
export function useChatClose() {

    const chat = (sid: string | null | undefined) => (sid ? oldState.value.sessions.find(s => s.id === sid) : undefined);
    /** a running main or manual chat (home: its tmux runs) that neither works nor waits on you; the server checks the rest */
    const canClose = (sid: string | null | undefined) => {
        const s = chat(sid);
        return !!s && !!s.home && !s.parentId && !s.helper && s.status !== 'working' && !waitsOnYou(s);
    };

    async function close(sid: string) {

        if (!chat(sid)?.manual && !confirm('Close this chat? Its Claude ends; opening the chat or sending to it resumes the conversation.')) {
            return;
        }
        const r = await api(`/api/chats/close?id=${encodeURIComponent(sid)}`, { method: 'POST' }).catch(() => null);
        if (!r?.ok) {
            useNotice().showError(r ? await r.text() : 'Couldn’t reach Homebase to close this chat');
            return;
        }
        renderBoard();
    }

    return { canClose, close };
}

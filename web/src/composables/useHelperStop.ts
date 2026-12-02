import { api } from 'old/core.js';
import { renderBoard } from 'old/list.js';
import { useNotice } from './useNotice';

/** The Stop button of a helper that runs in its own chat (server/helpers.mjs): closes its tmux and worktree, as
 *  `homebase helper stop` does; the button (ConfirmStop) asks first. stopTurn only interrupts a chat's running turn. */
export function useHelperStop() {

    const canStop = (x: WorkItem) => !!x.helperSession && !x.helperClosed;
    /** where the user can watch it outside Homebase */
    const attachHint = (x: WorkItem) => `Stop this helper · ${x.helperDriver === 'stream' ? 'homebase helper tmux ' : 'tmux attach -t cc-'}${x.helperSession!.slice(0, 8)}`;

    const stop = (x: WorkItem) => stopId(x.helperSession!);

    /** Closes the helper with this chat id (its unmerged work stays, Re-open still works). */
    async function stopId(id: string) {

        const r = await api(`/api/helpers/stop?id=${encodeURIComponent(id)}`, { method: 'POST' }).catch(() => null);
        if (!r?.ok) {
            useNotice().showError(r ? await r.text() : 'Couldn’t reach Homebase to stop this helper');
            return;
        }
        renderBoard();
    }

    const canReopen = (x: WorkItem) => !!x.helperSession && !!x.helperClosed;

    /** Re-open: the closed helper resumes in its worktree, as `homebase helper reopen` does. */
    async function reopen(x: WorkItem) {

        const r = await api(`/api/helpers/reopen?id=${encodeURIComponent(x.helperSession!)}`, { method: 'POST' }).catch(() => null);
        if (!r?.ok) {
            useNotice().showError(r ? await r.text() : 'Couldn’t reach Homebase to re-open this helper');
            return;
        }
        renderBoard();
    }

    /** Interrupts the chat's running turn (Esc in Claude), the chat stays open. */
    async function stopTurn(sid: string) {

        const r = await api(`/api/interrupt?id=${encodeURIComponent(sid)}`, { method: 'POST' }).catch(() => null);
        if (!r?.ok) {
            useNotice().showError(r ? await r.text() : 'Couldn’t reach Homebase to stop this turn');
        }
    }

    return { canStop, canReopen, attachHint, stop, stopId, reopen, stopTurn };
}

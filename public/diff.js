// The Changes view's old-page side (GET /api/diff, server/diff.mjs; read-only). The panel is a Vue island
// (web/src/islands/Diff.vue): this file puts it into the page; the chat head's button is in islands/ChatHead.vue.
import { el, hooks, vue } from './core.js';

// Resolves to the unmount, or to null when web/ isn't built.
/** @param {string} name @param {HTMLElement} host @param {object} [props] @returns {Promise<(() => void) | null>} */
const mount = (name, host, props) => vue.load().then(m => m?.mount(name, host, props) ?? null);

/** @type {{ host: HTMLElement, back: Element | null, unmount: (() => void) | null } | null} */
let panel = null;

// Opens the panel for a session's folder, or with item (a work item's key) for that item's worktree.
/** @param {string} sid @param {string | null} [item] */
export function openDiff(sid, item = null) {
    if (panel) { // one at a time
        return;
    }
    const mine = panel = { host: el('div', 'dv-host'), back: document.activeElement, unmount: null };
    document.body.append(mine.host); // a slide-in (a modal <dialog>), so it shows over whichever phone pane is up
    mount('Diff', mine.host, { sid, item }).then(unmount => {
        if (panel !== mine) { // closed before it was up
            unmount?.();
        } else if (unmount) {
            mine.unmount = unmount;
        } else {
            closeDiff();
        }
    });
}

export function closeDiff() {
    if (!panel) {
        return;
    }
    const { host, back, unmount } = panel;
    panel = null;
    unmount?.();
    host.remove();
    if (back instanceof HTMLElement && back.isConnected) {
        back.focus({ preventScroll: true });
    } else {
        hooks.refocus?.(); // the row it was opened from was redrawn meanwhile
    }
}

// The shown chat, for the chat head's Changes button (useChatDiffCount in web/src/composables/useDiffCounts.ts), read after the bump.
export const chatHead = { session: /** @type {Session | null} */ (null) };
/** @param {Session | null} s */
export function syncDiff(s) {
    chatHead.session = s;
    vue.bump();
}

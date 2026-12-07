import { watch } from 'vue';
import { oldState } from '@/old';

const MS = 150; // short: the browser tests click a row only once it has stood still for two frames (tests/browser/cdp.mjs)
const ROWS = 'tr[data-key]';

/**
 * Rows glide to their new place when a redraw moves them, also from one section's table to another's (FLIP by
 * data-key, so TransitionGroup's one-list moves wouldn't do), new rows fade in, and a row that just arrived in Needs
 * you flashes once. No motion with prefers-reduced-motion; the flash is colour only and stays.
 */
export function useRowMotion(root: () => HTMLElement | null) {

    let before = new Map<string, { rect: DOMRect; needs: boolean }>();
    const rows = () => [...root()?.querySelectorAll<HTMLElement>(ROWS) ?? []];
    const inNeeds = (e: HTMLElement) => !!e.closest('#needs-you');

    // before the redraw: where each row is. oldState is a shallowRef the old page triggers, so this runs on every bump.
    watch(oldState, () => {
        before = new Map(rows().map(e => [e.dataset.key!, { rect: e.getBoundingClientRect(), needs: inNeeds(e) }]));
    }, { flush: 'pre' });

    watch(oldState, () => {
        if (!before.size) {
            return; // the first drawing: nothing moved
        }
        const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
        for (const e of rows()) {
            const was = before.get(e.dataset.key!), now = e.getBoundingClientRect();
            if (!now.height) {
                continue; // hidden (the phone's other tab)
            }
            if (inNeeds(e) && !was?.needs) {
                e.animate([{ backgroundColor: getComputedStyle(e).getPropertyValue('--needs-bg') }, {}], { duration: 1200, easing: 'ease-out' });
            }
            if (still) {
                continue;
            }
            if (!was) {
                e.animate([{ opacity: 0 }, {}], { duration: MS, easing: 'ease-out' });
            } else if (was.rect.height && Math.abs(was.rect.top - now.top) > 1) {
                e.animate([{ transform: `translateY(${was.rect.top - now.top}px)` }, {}], { duration: MS, easing: 'ease-out' });
            }
        }
    }, { flush: 'post' });
}

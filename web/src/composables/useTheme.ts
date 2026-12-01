import { shallowRef } from 'vue';
import { store } from 'old/core.js';
import { themeById, type ThemeId } from '../lib/theme.ts';

const KEY = 'hb-theme';
const theme = shallowRef<ThemeId>(themeById(store.get(KEY)).id);

/** Applies a theme to the page: data-theme for the tokens, the wa-dark class for Web Awesome, the browser chrome colour. */
function apply(id: ThemeId) {
    const t = themeById(id);
    document.documentElement.dataset.theme = t.id;
    document.documentElement.classList.toggle('wa-dark', t.id !== 'light');
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', t.themeColor);
}
apply(theme.value);

/** The colour theme, kept per browser (localStorage), not on the server. */
export function useTheme() {
    return {
        theme,
        set(id: ThemeId) {
            theme.value = themeById(id).id;
            store.set(KEY, theme.value);
            apply(theme.value);
        }
    };
}

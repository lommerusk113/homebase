<script setup lang="ts">
// A row's chevron menu: shows on the row's hover or focus (always on touch), closes on a pick, outside click or Esc.
// Slot: the items, plain <button>s. The list is fixed to the chevron, so a row cell's overflow never clips it; a scroll closes it.
import { ref, useTemplateRef } from 'vue';
import { onClickOutside, useEventListener } from '@vueuse/core';

withDefaults(defineProps<{ label?: string }>(), { label: 'More actions' });
const open = ref(false);
const root = useTemplateRef<HTMLDetailsElement>('root');

const at = ref({ top: 0, right: 0 });

onClickOutside(root, () => {
    open.value = false;
});
useEventListener(window, 'scroll', () => {
    open.value = false;
}, { capture: true, passive: true });
const onToggle = (e: Event) => {
    open.value = (e.target as HTMLDetailsElement).open;
    const r = root.value?.querySelector('summary')?.getBoundingClientRect();
    if (open.value && r) {
        at.value = { top: r.bottom + 4, right: window.innerWidth - r.right };
    }
};
const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && open.value) {
        e.stopPropagation();
        open.value = false;
        root.value?.querySelector('summary')?.focus();
    }
};
</script>

<template>
    <details ref="root" class="row-menu" :open="open" @toggle="onToggle" @click.stop @keydown="onKey">
        <summary :aria-label="label" :title="label">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" /></svg>
        </summary>
        <div class="rm-list" role="menu" :style="{ top: `${at.top}px`, right: `${at.right}px` }" @click="open = false"><slot /></div>
    </details>
</template>

<style scoped>
.row-menu { position: relative; flex: none; }
summary { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 8px; color: var(--muted); cursor: pointer; list-style: none; opacity: .55; }
summary::-webkit-details-marker { display: none; }
summary:hover, summary:focus-visible, .row-menu[open] > summary { opacity: 1; }
@media (hover: hover) {
    /* no :global() here: Vue drops everything after it, which hid the whole row */
    :is(.c-row, .hb-row, tr):not(:hover):not(:focus-within) .row-menu:not([open]) > summary { opacity: 0; }
}
@media (hover: none) {
    summary { width: 44px; height: 44px; opacity: 1; }
    .rm-list :slotted(button), .rm-list :slotted(a) { min-height: 44px; }
}
.rm-list { position: fixed; z-index: 30; display: flex; flex-direction: column; min-width: 220px; max-width: 86vw; padding: 6px; background: var(--bg); border: 1px solid var(--line); border-radius: 12px; box-shadow: var(--shadow); font-size: 14px; }
.rm-list :slotted(button), .rm-list :slotted(a) { display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 12px; border: none; border-radius: 8px; background: none; color: var(--fg); font: inherit; text-align: left; text-decoration: none; cursor: pointer; }
.rm-list :slotted(button:hover), .rm-list :slotted(a:hover) { background: var(--hover); }
</style>

<script setup lang="ts">
// "?" beside the first section header: the dot colours and where rows sit, in a popover (light-dismiss, never truncated).
import { useId, useTemplateRef } from 'vue';
import StateDot from '@/components/StateDot.vue';
import type { DotState } from '@/lib/rows';

const id = `lh-${useId()}`;
const panel = useTemplateRef('panel');
const btn = useTemplateRef('btn');
const DOTS: [DotState, string][] = [['asks', 'needs you'], ['working', 'working'], ['idle', 'idle or waiting'], ['readonly', 'read only']];

// the popover sits in the top layer: put it under the button, kept inside the viewport
function place(e: Event) {
    const p = panel.value, b = btn.value;
    if (!p || !b || (e as ToggleEvent).newState !== 'open') {
        return;
    }
    const r = b.getBoundingClientRect();
    p.style.top = `${r.bottom + 6}px`;
    p.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - p.offsetWidth - 8))}px`;
}
</script>

<template>
    <button ref="btn" type="button" class="lh-btn" :popovertarget="id" aria-label="How to read this" title="How to read this" />
    <Teleport to="body">
        <div :id ref="panel" popover class="lh-panel" role="note" @toggle="place">
            <span v-for="[state, text] in DOTS" :key="state" class="lh-dot"><StateDot :state :tip="text" />{{ text }}</span>
            <span>Rows sit where the next move is.</span>
        </div>
    </Teleport>
</template>

<style scoped>
.lh-btn { flex: none; align-self: center; width: 18px; height: 18px; padding: 0; border: 1px solid var(--line); border-radius: 50%; background: none; color: var(--muted); font: inherit; font-size: 11px; font-weight: 700; line-height: 1; cursor: pointer; }
.lh-btn::after { content: '?'; } /* not text: the section header's text stays its title and count */
.lh-btn:hover { color: var(--text); }
@media (max-width: 900px) { .lh-btn { width: 28px; height: 28px; font-size: 13px; } }
.lh-panel { position: fixed; inset: auto; margin: 0; max-width: min(320px, calc(100vw - 16px)); display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--th-raised); color: var(--muted); font-size: 12px; line-height: 1.5; text-transform: none; letter-spacing: 0; font-weight: 400; }
.lh-panel:not(:popover-open) { display: none; }
.lh-dot { display: inline-flex; align-items: center; gap: 8px; }
.lh-dot :deep(.state-dot) { animation: none; }
</style>

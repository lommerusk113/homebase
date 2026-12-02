<script setup lang="ts">
// "How to read this": the dot colours and where rows sit, above the board until "Got it" (kept per browser).
import { ref } from 'vue';
import { store } from 'old/core.js';
import StateDot from '@/components/StateDot.vue';
import type { DotState } from '@/lib/rows';

const KEY = 'board-legend-seen';
const shown = ref(store.get(KEY) !== '1');
const DOTS: [DotState, string][] = [['asks', 'needs you'], ['working', 'working'], ['idle', 'idle or waiting'], ['readonly', 'read only']];

function dismiss() {
    shown.value = false;
    store.set(KEY, '1');
}
</script>

<template>
    <section v-if="shown" class="b-legend" aria-label="How to read this">
        <span class="bl-text">
            <span v-for="[state, text] in DOTS" :key="state" class="bl-dot"><StateDot :state :tip="text" />{{ text }}</span>
            <span>· rows sit where the next move is.</span>
        </span>
        <button type="button" class="bl-ok" @click="dismiss">Got it</button>
    </section>
</template>

<style scoped>
.b-legend { flex-shrink: 0; display: flex; flex-wrap: nowrap; align-items: center; gap: 6px 10px; padding: 6px 8px 6px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--th-raised); font-size: 12px; line-height: 1.5; color: var(--muted); }
.bl-text { flex: 1 1 0; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bl-dot { display: inline-flex; align-items: center; gap: 5px; margin-right: 10px; white-space: nowrap; }
.bl-dot :deep(.state-dot) { animation: none; }
.bl-ok { flex: none; height: 32px; padding: 0 12px; border: 0; border-radius: 8px; background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--accent); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
.bl-ok:hover { filter: brightness(1.12); }
</style>

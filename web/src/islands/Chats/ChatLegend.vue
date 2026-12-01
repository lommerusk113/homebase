<script setup lang="ts">
// What the dots mean, above the chats.
import StateDot from '@/components/StateDot.vue';
import type { DotState } from '@/lib/rows';

const KEYS: [DotState, string][] = [['asks', 'Needs you'], ['working', 'Working'], ['idle', 'Idle'], ['readonly', 'Read only']];
</script>

<template>
    <p class="cl-legend">
        <span v-for="[state, word] in KEYS" :key="state"><StateDot :state="state" />{{ word }}</span>
    </p>
</template>

<style scoped>
.cl-legend { display: flex; flex-wrap: wrap; gap: 6px 14px; margin: 0; color: var(--muted); font-size: 12px; }
.cl-legend span { display: inline-flex; align-items: center; gap: 6px; }
</style>

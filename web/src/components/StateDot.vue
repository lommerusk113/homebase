<script setup lang="ts">
// A chat's or row's state as a dot, its plain word as the tooltip. One colour per state: amber needs you, blue working,
// red failed, green ready, violet review, grey idle; a ring is read only.
import { computed } from 'vue';
import type { Reason } from '@/lib/rows';

export type DotState = Reason | 'working' | 'review' | 'idle' | 'readonly';

const props = defineProps<{ state: DotState; tip?: string }>();
const WORDS: Record<DotState, string> = {
    asks: 'Needs your answer', failed: 'Failed', ready: 'Ready to merge', died: 'Stopped mid-turn', working: 'Working',
    review: 'In review', idle: 'Idle', readonly: 'Read only',
};
const word = computed(() => props.tip ?? WORDS[props.state]);
</script>

<template>
    <span class="state-dot" :class="state" :title="word" role="img" :aria-label="word" />
</template>

<style scoped>
.state-dot { flex: none; display: inline-block; width: 8px; height: 8px; border-radius: 50%; box-sizing: border-box; background: var(--c-idle); }
.asks { background: var(--c-needs); }
.working { background: var(--c-doing); animation: sd-pulse 1.6s ease-in-out infinite; }
.failed, .died { background: var(--c-danger); }
.ready { background: var(--c-ready); }
.review { background: var(--c-review); }
.readonly { background: none; border: 1.5px solid var(--c-idle); }
@keyframes sd-pulse { 50% { opacity: .45; } }
@media (prefers-reduced-motion: reduce) { .working { animation: none; } }
</style>

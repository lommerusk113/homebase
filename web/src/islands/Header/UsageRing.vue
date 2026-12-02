<script setup lang="ts">
// The usage ring: how much of the 5-hour limit is used, loud amber above 80%; opens the popover.
import { computed } from 'vue';
import { useLimits } from '@/composables/useLimits';

defineProps<{ open: boolean }>();
defineEmits<{ toggle: [] }>();

const { windows } = useLimits();
// the ring and its label show the week, the quieter budget; loud when either window is nearly used up
const week = computed(() => windows.value.find(w => w.label === 'Week') ?? windows.value[0]);
const used = computed(() => (week.value ? 100 - week.value.left : 0));
const loud = computed(() => windows.value.some(w => w.left < 20));
const C = 2 * Math.PI * 8;
</script>

<template>
    <button v-if="windows.length" id="usage-ring" type="button" class="inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-2 text-xs font-medium" :class="loud ? 'ring-1' : ''" :style="loud ? 'color: var(--c-needs); --tw-ring-color: var(--needs-line); background: var(--needs-bg)' : 'color: var(--muted)'" :aria-expanded="open" aria-haspopup="true" :title="`Usage · ${windows.map(w => `${w.label.toLowerCase()} ${100 - w.left}%`).join(', ')}`" aria-label="Usage" @click="$emit('toggle')">
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" class="-rotate-90">
            <circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="2.5" />
            <circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" :stroke-dasharray="C" :stroke-dashoffset="C * (1 - used / 100)" />
        </svg>
        <span class="usage-lbl">Claude usage · {{ week?.label.toLowerCase() }} {{ used }}%</span>
    </button>
</template>

<style scoped>
@media (max-width: 900px) { .usage-lbl { display:none; } #usage-ring { display:none; } /* phone: no room beside the Needs you pill and Settings */ }
</style>

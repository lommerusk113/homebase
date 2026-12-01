<script setup lang="ts">
// The usage ring: how much of the 5-hour limit is used, loud amber above 80%; opens the popover.
import { computed } from 'vue';
import { useLimits } from '@/composables/useLimits';

defineProps<{ open: boolean }>();
defineEmits<{ toggle: [] }>();

const { windows } = useLimits();
const used = computed(() => (windows.value[0] ? 100 - windows.value[0].left : 0));
const loud = computed(() => used.value > 80);
const C = 2 * Math.PI * 8;
</script>

<template>
    <button v-if="windows.length" id="usage-ring" type="button" class="inline-flex size-8 items-center justify-center rounded-full" :class="loud ? 'ring-1' : ''" :style="loud ? 'color: var(--c-needs); --tw-ring-color: var(--needs-line); background: var(--needs-bg)' : 'color: var(--muted)'" :aria-expanded="open" aria-haspopup="true" :title="`${used}% of your 5-hour limit used`" aria-label="Usage" @click="$emit('toggle')">
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" class="-rotate-90">
            <circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="2.5" />
            <circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" :stroke-dasharray="C" :stroke-dashoffset="C * (1 - used / 100)" />
        </svg>
    </button>
</template>

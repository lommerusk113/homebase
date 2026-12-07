<script setup lang="ts">
// The usage chip: how much of the week is used, loud amber above 80%; opens the popover.
import { computed } from 'vue';
import { useLimits } from '@/composables/useLimits';

defineProps<{ open: boolean }>();
defineEmits<{ toggle: [] }>();

const { windows, loaded } = useLimits();
// the label shows the week, the quieter budget; loud when either window is nearly used up
const week = computed(() => windows.value.find(w => w.label === 'Week') ?? windows.value[0]);
const used = computed(() => (week.value ? 100 - week.value.left : 0));
const loud = computed(() => windows.value.some(w => w.left < 20));
</script>

<template>
    <button v-if="windows.length" id="usage-ring" type="button" class="inline-flex h-8 items-center justify-center rounded-full px-2 text-xs font-medium" :class="loud ? 'ring-1' : ''" :style="loud ? 'color: var(--c-needs); --tw-ring-color: var(--needs-line); background: var(--needs-bg)' : 'color: var(--muted)'" :aria-expanded="open" aria-haspopup="true" :title="`Usage · ${windows.map(w => `${w.label.toLowerCase()} ${100 - w.left}%`).join(', ')}`" aria-label="Usage" @click="$emit('toggle')">
        <span class="usage-lbl">{{ used }}% used</span>
    </button>
    <span v-else-if="!loaded" class="usage-hold inline-block h-8 w-[88px]" aria-hidden="true"></span>
</template>

<style scoped>
@media (max-width: 900px) { .usage-lbl { display:none; } #usage-ring, .usage-hold { display:none; } /* phone: no room beside the Needs you pill and Settings */ }
</style>

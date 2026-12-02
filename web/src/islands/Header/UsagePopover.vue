<script setup lang="ts">
// Both limit windows with what is used and when each resets ("resets in 1h20m", exact time in the tooltip).
import { useLimits } from '@/composables/useLimits';

const { windows, updated, pace } = useLimits();
const color = (left: number) => (left >= 50 ? 'var(--c-ready)' : left >= 20 ? 'var(--c-warn)' : 'var(--c-danger)');
</script>

<template>
    <div id="usage-pop" role="dialog" aria-label="Usage" class="absolute right-0 top-full z-50 mt-2 flex w-64 flex-col gap-3 rounded-lg border p-3 text-xs" style="background: var(--bg); border-color: var(--line); box-shadow: var(--shadow)">
        <div v-for="w in windows" :key="w.label" class="flex flex-col gap-1">
            <div class="flex justify-between"><span class="font-semibold">{{ w.label }}</span><span :style="{ color: color(w.left) }">{{ 100 - w.left }}% used</span></div>
            <span :title="`Resets ${w.when}`" style="color: var(--muted)">{{ w.tip.split(' · ')[1].replace(/ \(.*/, '') }}</span>
        </div>
        <span v-if="pace" style="color: var(--c-warn)">Empty in ~{{ pace }}m at this pace</span>
        <span v-if="updated" style="color: var(--muted)">{{ updated }}</span>
    </div>
</template>

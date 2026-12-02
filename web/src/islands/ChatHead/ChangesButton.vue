<script setup lang="ts">
// "Changes" with the number of files the shown chat changed; opens the Changes view (d).
import { ChatDiffKey, useInjected } from '@/keys';

const { sid, n, open } = useInjected(ChatDiffKey);
</script>

<template>
    <button id="c-diff" class="ch-changes" type="button" title="What this chat changed (d)" :hidden="!sid" @click="open">
        Changes<template v-if="n"> <span class="ch-dot">·</span> <span class="c-diff-n">{{ n }}</span> {{ n === 1 ? 'file' : 'files' }}</template>
    </button>
</template>

<style scoped>
.ch-changes { height:28px; display:inline-flex; align-items:center; gap:4px; padding:0 12px; border-radius:8px; font-size:12px; color:var(--fg); background:color-mix(in srgb, var(--fg) 9%, transparent); white-space:nowrap; }
.ch-changes:hover { background:color-mix(in srgb, var(--fg) 15%, transparent); }
.ch-changes:focus-visible { outline:2px solid var(--accent); outline-offset:1px; }
.ch-changes .c-diff-n { padding:0; background:none; font-weight:600; }
.ch-dot { color:var(--muted); }
@media (max-width: 900px) { .ch-changes { height:44px; } }
</style>

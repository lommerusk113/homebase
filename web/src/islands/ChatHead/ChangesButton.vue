<script setup lang="ts">
// "Changes" with the number of files the shown chat changed; opens the Changes view (d).
import { ChatDiffKey, useInjected } from '@/keys';

const { sid, n, open } = useInjected(ChatDiffKey);
</script>

<template>
    <button id="c-diff" class="ch-changes" type="button" title="What this chat changed (d)" :hidden="!sid" @click="open">
        Changes<span class="c-diff-n" :hidden="!n" :aria-label="`${n} changed files`">{{ n }}</span>
    </button>
</template>

<style scoped>
.ch-changes { height:28px; display:inline-flex; align-items:center; gap:6px; padding:0 12px; border-radius:8px; font-size:12px; color:var(--fg); background:color-mix(in srgb, var(--fg) 9%, transparent); white-space:nowrap; }
.ch-changes:hover { background:color-mix(in srgb, var(--fg) 15%, transparent); }
.ch-changes:focus-visible { outline:2px solid var(--accent); outline-offset:1px; }
@media (max-width: 900px) { .ch-changes { height:44px; } }
</style>

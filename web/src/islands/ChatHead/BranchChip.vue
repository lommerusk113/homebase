<script setup lang="ts">
// The shown chat's git branch; amber on a work repo's default branch.
import { ChatHeadKey, useInjected } from '@/keys';

const { branch, branchWarn } = useInjected(ChatHeadKey);
</script>

<template>
    <span class="ch-branch" :class="{ warn: branchWarn }" :title="`Branch ${branch}`" :hidden="!branch">
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="6" cy="5" r="2" /><circle cx="6" cy="19" r="2" /><circle cx="18" cy="8" r="2" /><path d="M6 7v10M18 10c0 4-6 4-12 7" /></svg>
        <span id="c-branch" class="ch-branch-text">{{ branch }}</span>
    </span>
</template>

<style scoped>
.ch-branch { display:inline-flex; align-items:center; gap:5px; max-width:200px; min-width:0; font-size:12px; color:var(--muted); }
.ch-branch.warn { color:var(--c-warn); }
.ch-branch-text { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-family:ui-monospace, Menlo, monospace; }
</style>

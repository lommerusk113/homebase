<script setup lang="ts">
// "Needs you 3": scrolls the board to its Needs you group; hidden when nothing waits.
import { useNeedsCount } from '@/composables/useNeedsCount';

const count = useNeedsCount();
const go = () => document.getElementById('needs-you')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
</script>

<template>
    <button v-if="count" id="needs-pill" type="button" aria-label="Needs you" class="inline-flex h-[26px] items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-semibold" style="color: var(--c-needs); background: var(--needs-bg); border-color: var(--needs-line)" title="Chats and rows waiting on you" @click="go">
        <span class="np-word">Needs you</span> <span class="tabular-nums">{{ count }}</span>
    </button>
</template>

<style scoped>
@media (max-width: 900px) { #needs-pill { height: 44px; } }
@media (max-width: 640px) { .np-word { display: none; } }
</style>

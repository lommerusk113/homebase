<script setup lang="ts">
import { usePanel } from '@/composables/usePanel';
import { showProjects } from '@/composables/useProjects';

const panel = usePanel();
const go = () => { panel.close(); showProjects(); };
</script>

<template>
    <button id="manage" type="button" class="h-9 rounded-lg border px-3 text-[13px]" style="border-color: var(--line); background: var(--hover)" @click="go">Manage projects…</button>
</template>

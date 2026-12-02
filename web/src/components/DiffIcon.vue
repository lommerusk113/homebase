<script setup lang="ts">
// A work row's "Changes" menu entry, only while the row's own worktree has changes; it opens the Changes view on that worktree.
import { useRowDiffCount } from '@/composables/useDiffCounts';

const props = defineProps<{ item: WorkItem }>();
const { n, open } = useRowDiffCount(() => props.item);
</script>

<template>
    <button v-if="n" type="button" class="dv-row" aria-label="Changes" title="Changes" @click="open">Changes</button>
</template>

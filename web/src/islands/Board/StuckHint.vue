<script setup lang="ts">
// "stuck?" beside a working row's title once it has been silent 10 minutes; the tooltip says how long.
import { computed } from 'vue';
import { stuckHint } from '@/lib/rows';
import { serverNow } from '@/lib/time';

/** at: the row's newest output */
const props = defineProps<{ at: number | null | undefined }>();
const hint = computed(() => stuckHint(props.at, serverNow()));
</script>

<template>
    <span v-if="hint" class="stuck-hint" :title="`${hint.tip}; open it to check`">{{ hint.hint }}</span>
</template>

<style scoped>
.stuck-hint { flex: none; margin-left: 6px; padding: 0 6px; border-radius: 999px; background: color-mix(in srgb, var(--c-needs) 15%, transparent); color: var(--c-needs); font-size: 11px; font-weight: 600; }
</style>

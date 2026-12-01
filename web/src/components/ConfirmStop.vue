<script setup lang="ts">
// Stop with a confirm: the first click asks "Stop helper?" with Stop / Cancel, only Stop emits. Clicks stay off the row.
import { ref } from 'vue';

/** tip: the Stop button's tooltip */
withDefaults(defineProps<{ label?: string; question?: string; tip?: string; busy?: boolean }>(), { label: 'Stop', question: 'Stop helper?', tip: undefined, busy: false });
defineEmits<{ stop: [] }>();
const asking = ref(false);
</script>

<template>
    <span class="confirm-stop" @click.stop>
        <button v-if="!asking" type="button" class="cs-ghost cs-ask" :title="tip" :disabled="busy" @click="asking = true">{{ label }}</button>
        <template v-else>
            <span class="cs-q">{{ question }}</span>
            <button type="button" class="cs-stop" @click="asking = false; $emit('stop')">Stop</button>
            <button type="button" class="cs-ghost cs-cancel" @click="asking = false">Cancel</button>
        </template>
    </span>
</template>

<style scoped>
.confirm-stop { display: inline-flex; align-items: center; gap: 6px; flex: none; }
.cs-q { font-size: 12px; color: var(--c-danger); }
button { display: inline-flex; align-items: center; height: 32px; padding: 0 12px; border: none; border-radius: 8px; font: inherit; font-size: 13px; font-weight: 500; cursor: pointer; white-space: nowrap; }
.cs-ghost { background: none; color: var(--muted); }
.cs-ghost:hover:not(:disabled) { background: color-mix(in srgb, var(--c-danger) 14%, transparent); color: var(--c-danger); }
.cs-stop { background: var(--c-danger); color: var(--bg); }
@media (hover: none) { button { height: 44px; } }
</style>

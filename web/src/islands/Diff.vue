<script setup lang="ts">
// The Changes view, a wide slide-in: the changed files left, the picked file's unified diff right; on a phone full screen,
// the list first, then the diff with a back button. public/diff.js mounts it per opening and unmounts it on close; closing
// the slide-in (its ×, Esc, the scrim) closes it the same way.
import { onMounted, onUnmounted, provide, watch } from 'vue';
import { useEventListener } from '@vueuse/core';
import { plainKeysOff } from 'old/core.js';
import { DiffKey } from '@/keys';
import { useDiff } from '@/composables/useDiff';
import { usePanel } from '@/composables/usePanel';
import SlideIn from '@/components/SlideIn.vue';
import DiffHead from './Diff/DiffHead.vue';
import DiffFiles from './Diff/DiffFiles.vue';
import DiffPane from './Diff/DiffPane.vue';

const props = defineProps<{ sid: string; item: string | null }>();
const diff = useDiff(props.sid, props.item);
const { one, empty, loading } = diff;
const STEPS: Record<string, 1 | -1> = { j: 1, ArrowDown: 1, k: -1, ArrowUp: -1 };

provide(DiffKey, diff);

const slide = usePanel();
watch(() => slide.current.value, p => p !== 'changes' && diff.close());
onUnmounted(() => slide.current.value === 'changes' && slide.close());

// while the panel is up its keys are its own: the board's shortcuts (keys.js) never see them; typing in the chat is left alone
useEventListener(window, 'keydown', (e: KeyboardEvent) => {
    if ((e.target as Element).closest?.('input, textarea, select, [contenteditable], wa-input, wa-textarea')) {
        return;
    }
    e.stopPropagation();
    if (e.metaKey || e.ctrlKey || e.altKey || plainKeysOff(e)) {
        return;
    }
    if (e.key === 'Escape') {
        diff.close();
    } else if (e.key === 'r') {
        diff.load();
    } else if (STEPS[e.key]) {
        diff.step(STEPS[e.key]);
    } else {
        return;
    }
    e.preventDefault();
}, true);

onMounted(() => {
    slide.open('changes');
    diff.load();
});
</script>

<template>
    <SlideIn name="changes" title="Changes" wide>
        <div class="dv" :class="{ one, empty, loading }" role="region" aria-label="Changes" tabindex="-1" autofocus>
            <DiffHead />
            <div class="dv-body">
                <DiffFiles />
                <DiffPane />
            </div>
        </div>
    </SlideIn>
</template>

<style scoped>
/* fills the slide-in's body instead of covering the board card */
.dv { position:static; height:calc(100% + 32px); margin:-16px -18px; }
</style>

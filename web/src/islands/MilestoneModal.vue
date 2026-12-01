<script setup lang="ts">
// The milestone's issues as a modal on wide windows (Issues.vue, still mounted in #issues, is moved in here while it is open);
// narrow windows keep the Issues tab (issues.js narrow()). issues.js showTab / activeTab reach it through hooks.
import { onUnmounted, useTemplateRef, watch } from 'vue';
import { hooks } from 'old/core.js';
import SlideIn from '@/components/SlideIn.vue';
import { usePanel } from '@/composables/usePanel';

const panel = usePanel();
const slot = useTemplateRef<HTMLElement>('slot');
const pill = useTemplateRef<HTMLElement>('pill');
const pillEl = () => document.getElementById('milestone-slot') as HTMLElement;
const issues = () => document.getElementById('issues') as HTMLElement;

hooks.showMilestone = on => {
    if (on) {
        panel.open('milestone');
    } else if (panel.current.value === 'milestone') {
        panel.close();
        document.querySelector<HTMLDialogElement>('dialog.slide-in.modal')?.close(); // now, so focus can move on in the same keypress
    }
};
hooks.milestoneOpen = () => panel.current.value === 'milestone';

// the issues pane lives in the dialog only while it is open, so the narrow layout finds it in the board
const home = issues().parentElement as HTMLElement, next = issues().nextSibling;
const pillHome = pillEl().parentElement as HTMLElement, pillNext = pillEl().nextSibling;
watch(() => panel.current.value === 'milestone', open => {
    if (open) {
        pill.value?.append(pillEl()); // the modal covers the header: the milestone switch comes along
        slot.value?.append(issues());
        issues().hidden = false;
    } else {
        issues().hidden = true;
        home.insertBefore(issues(), next);
        pillHome.insertBefore(pillEl(), pillNext);
    }
}, { flush: 'post' });

onUnmounted(() => { hooks.showMilestone = hooks.milestoneOpen = undefined; });
</script>

<template>
    <SlideIn name="milestone" title="Milestone issues" modal pass-keys>
        <div ref="pill"></div>
        <div ref="slot"></div>
    </SlideIn>
</template>

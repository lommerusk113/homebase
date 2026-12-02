<script setup lang="ts">
// One shell for every slide-in (Settings, Chats, Changes, Done) and the centred modal (Milestone): open while usePanel's
// current is `name`. A native modal <dialog>: top layer (no portal, so it stays inside its island), the page behind is
// inert, Esc closes, focus returns to the opener. Its keys stay its own: keys.js never sees them. Full screen on a phone.
import { useTemplateRef, watch } from 'vue';
import { type Panel, usePanel } from '@/composables/usePanel';

const props = defineProps<{ name: Panel; title: string; modal?: boolean; wide?: boolean; passKeys?: boolean }>();
const { current, close } = usePanel();
const dlg = useTemplateRef<HTMLDialogElement>('dlg');

watch(() => current.value === props.name, on => {
    if (on && !dlg.value?.open) {
        dlg.value?.showModal();
    } else if (!on && dlg.value?.open) {
        dlg.value.close();
    }
}, { flush: 'post' });

// Esc (the dialog's cancel) and closing from inside both end here
const onClose = () => {
    if (current.value === props.name && !dlg.value?.open) { // a late close event never shuts it again after a quick reopen
        close();
    }
};
// a click on the dialog itself, not its box, is the scrim
const onScrim = (e: MouseEvent) => {
    if (e.target === dlg.value) {
        close();
    }
};
</script>

<template>
    <dialog ref="dlg" class="slide-in" :class="{ modal, wide }" :aria-label="title" @close="onClose" @click="onScrim" @keydown="e => passKeys || e.stopPropagation()">
        <div class="si-box">
            <div class="si-head">
                <h2>{{ title }}</h2>
                <button type="button" class="si-x" :aria-label="`Close ${title}`" title="Close (Esc)" @click="close">
                    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
            </div>
            <div class="si-body hb-scroll"><slot /></div>
        </div>
    </dialog>
</template>

<style scoped>
.slide-in { margin: 0 0 0 auto; padding: 0; border: none; width: min(440px, 100vw); max-width: 100vw; height: 100%; max-height: 100%; background: none; color: var(--fg); }
.slide-in.wide { width: min(960px, 100vw); }
.slide-in.modal { margin: auto; width: min(680px, calc(100vw - 24px)); height: auto; max-height: 86vh; }
.slide-in::backdrop { background: rgba(0, 0, 0, .6); }
.si-box { display: flex; flex-direction: column; box-sizing: border-box; height: 100%; max-height: inherit; background: var(--bg); border-left: 1px solid var(--line); box-shadow: -24px 0 60px rgba(0, 0, 0, .5); }
.modal .si-box { border: 1px solid var(--line); border-radius: 14px; box-shadow: 0 30px 80px rgba(0, 0, 0, .6); }
.si-head { display: flex; align-items: center; gap: 8px; padding: 12px 12px 12px 18px; border-bottom: 1px solid var(--line); }
.si-head h2 { flex: 1; margin: 0; font-size: 16px; font-weight: 600; }
.si-x { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border: none; border-radius: 8px; background: none; color: var(--muted); cursor: pointer; }
.si-x:hover { background: var(--hover); color: var(--fg); }
.si-body { flex: 1; min-height: 0; overflow: auto; padding: 16px 18px; }
@media (max-width: 900px) {
    .slide-in, .slide-in.wide, .slide-in.modal { margin: 0; width: 100vw; height: 100%; max-height: 100%; }
    .si-box, .modal .si-box { border: none; border-radius: 0; }
    .si-x { width: 44px; height: 44px; }
}
</style>

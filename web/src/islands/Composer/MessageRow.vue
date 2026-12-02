<script setup lang="ts">
// The field: the message box, and below it one bar: the chat options (⋮), the model, "Context n% full", "Compact" (a link) when due. Send is an icon beside the box's first line.
import { AttachmentsKey, ChatActionsKey, useInjected } from '@/keys';
import PlusMenu from './PlusMenu.vue';
import MessageBox from './MessageBox.vue';
import ModelPicker from './ModelPicker.vue';
import ContextUse from './ContextUse.vue';

const { dropping } = useInjected(AttachmentsKey);
const { compactDue, confirm } = useInjected(ChatActionsKey);
</script>

<template>
    <div class="c-row" :class="{ drop: dropping }">
        <div class="c-top">
            <MessageBox />
            <!-- mousedown: the tap leaves the focus in the box, so the phone's keyboard stays up -->
            <button class="c-attach c-send" id="send-btn" type="submit" aria-label="Send" title="Send" @mousedown.prevent>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
            </button>
        </div>
        <div class="c-bar">
            <PlusMenu />
            <ModelPicker />
            <ContextUse />
            <button class="c-compact" id="compact-nudge" type="button" :hidden="!compactDue" @click="confirm('compact')">Compact</button>
        </div>
    </div>
</template>

<style>
.c-row { flex-direction: column; align-items: stretch; }
.c-bar { display: flex; align-items: center; gap: 8px; }
.c-bar .c-ctx { margin-left: auto; }
.c-bar .c-chip { margin-left: 0; }
.c-top { display: flex; align-items: flex-start; gap: 6px; }
.c-top .c-send { display: grid; margin-top: 2px; width: 32px; height: 32px; background: none; color: var(--muted); opacity: .7; border-radius: 8px; }
.c-top .c-send:hover { background: none; color: var(--fg); opacity: 1; }
.c-top .c-send:disabled { opacity: .3; pointer-events: none; }
/* phone: Send is the main way to send, so it stays a filled button */
@media (max-width: 900px) {
    .c-top .c-send { background: var(--th-brand); color: var(--th-on-brand); opacity: 1; }
    .c-top .c-send:hover { background: var(--th-brand); color: var(--th-on-brand); filter: brightness(1.1); }
    .c-top .c-send:disabled { opacity: .45; }
}
.c-bar .c-compact { color: var(--accent); font-size: 12px; text-decoration: underline; text-underline-offset: 3px; }
.c-bar .c-ctx strong { font-weight: 600; }
.c-ctx.warn { color: var(--c-needs); }
.c-ctx.hot { color: var(--c-danger); font-weight: 600; }
</style>

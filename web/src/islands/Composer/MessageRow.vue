<script setup lang="ts">
// The field: the message box, and below it one bar: the chat options (⋮), the model, the context use, "Compact" when due, Send.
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
        <MessageBox />
        <div class="c-bar">
            <PlusMenu />
            <ModelPicker />
            <ContextUse />
            <button class="c-compact" id="compact-nudge" type="button" :hidden="!compactDue" @click="confirm('compact')">Compact?</button>
            <!-- mousedown: the tap leaves the focus in the box, so the phone's keyboard stays up -->
            <button class="c-attach c-send" id="send-btn" type="submit" aria-label="Send" @mousedown.prevent>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
            </button>
        </div>
    </div>
</template>

<style>
.c-row { flex-direction: column; align-items: stretch; }
.c-bar { display: flex; align-items: center; gap: 8px; }
.c-bar .c-ctx { margin-left: auto; }
.c-bar .c-chip { margin-left: 0; }
.c-bar .c-send { display: grid; align-self: center; width: var(--c-h); height: var(--c-h); color: var(--accent); }
.c-bar .c-compact { border: 1px solid var(--line); border-radius: var(--r-s); padding: 2px 8px; text-decoration: none; }
.c-ctx.warn { color: var(--c-needs); }
.c-ctx.hot { color: var(--c-danger); font-weight: 600; }
.c-bar .c-ctx .w { display: none; }
</style>

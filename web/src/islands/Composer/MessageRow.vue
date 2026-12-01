<script setup lang="ts">
// The field: the message box, and below it one bar: the chat options (⋮), the model, "Context n% full", "Compact" (a link) when due, Send.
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
            <button class="c-compact" id="compact-nudge" type="button" :hidden="!compactDue" @click="confirm('compact')">Compact</button>
            <!-- mousedown: the tap leaves the focus in the box, so the phone's keyboard stays up -->
            <button class="c-attach c-send" id="send-btn" type="submit" aria-label="Send" @mousedown.prevent>
                Send
            </button>
        </div>
    </div>
</template>

<style>
.c-row { flex-direction: column; align-items: stretch; }
.c-bar { display: flex; align-items: center; gap: 8px; }
.c-bar .c-ctx { margin-left: auto; }
.c-bar .c-chip { margin-left: 0; }
.c-bar .c-send { display: inline-flex; align-items: center; align-self: center; width: auto; height: 32px; padding: 0 16px; border-radius: 8px; background: var(--th-brand); color: var(--th-on-brand); font-weight: 600; font-size: 14px; }
.c-bar .c-send:hover { background: var(--th-brand); color: var(--th-on-brand); filter: brightness(1.1); }
.c-bar .c-compact { color: var(--accent); font-size: 12px; text-decoration: underline; text-underline-offset: 3px; }
.c-bar .c-ctx strong { font-weight: 600; }
.c-ctx.warn { color: var(--c-needs); }
.c-ctx.hot { color: var(--c-danger); font-weight: 600; }
</style>

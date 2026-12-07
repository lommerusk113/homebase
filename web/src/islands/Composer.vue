<script setup lang="ts">
// The chat's dock: the error line, the status line, the attached images and the message box, plus the dialogs its menu opens.
import { provide } from 'vue';
// the Web Awesome elements drawn here, defined before the first render (the page's loader would fetch them only after it)
import 'old/vendor/webawesome/components/textarea/textarea.js';
import 'old/vendor/webawesome/components/dropdown/dropdown.js';
import 'old/vendor/webawesome/components/dropdown-item/dropdown-item.js';
import 'old/vendor/webawesome/components/dialog/dialog.js';
import 'old/vendor/webawesome/components/button/button.js';
import { AttachmentsKey, ChatActionsKey, ComposerKey, ModelKey, NoticeKey, PushKey, StatusKey } from '@/keys';
import { useFeed } from '@/composables/useFeed';
import { useComposer } from '@/composables/useComposer';
import { useAttachments } from '@/composables/useAttachments';
import { useNotice } from '@/composables/useNotice';
import { useStatus } from '@/composables/useStatus';
import { useModel } from '@/composables/useModel';
import { useChatActions } from '@/composables/useChatActions';
import { usePush } from '@/composables/usePush';
import ErrorLine from './Composer/ErrorLine.vue';
import StatusLine from './Composer/StatusLine.vue';
import AttachedImages from './Composer/AttachedImages.vue';
import MessageRow from './Composer/MessageRow.vue';
import ChatDialogs from './Composer/ChatDialogs.vue';

const composer = useComposer(), attachments = useAttachments();
provide(ComposerKey, composer);
provide(AttachmentsKey, attachments);
provide(NoticeKey, useNotice());
provide(StatusKey, useStatus());
provide(ModelKey, useModel());
provide(ChatActionsKey, useChatActions());
const { view } = useFeed(); // nothing to chat with: no box, no status line
provide(PushKey, usePush());

const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');

function over(e: DragEvent) {
    if (hasFiles(e)) {
        e.preventDefault();
        attachments.dropping.value = true;
    }
}

function drop(e: DragEvent) {
    attachments.dropping.value = false;
    if (hasFiles(e)) {
        e.preventDefault();
        attachments.attach(e.dataTransfer?.files ?? []);
    }
}
</script>

<template>
    <form v-show="!view.none" class="c-input" id="send" @submit.prevent="composer.submit" @dragover="over" @dragleave="attachments.dropping.value = false" @drop="drop">
        <ErrorLine />
        <div class="composer">
            <StatusLine />
            <AttachedImages />
            <MessageRow />
        </div>
    </form>
    <ChatDialogs />
</template>

<style>
/* the dock's fixed height now fits the status line, one-line box and options bar; taller content still overflows upward */
/* the dock: centred at the transcript's 760px; the box a raised card with a strong edge and a shadow (design: composer) */
/* 128 = the working band (30 + 10 margin) in its place, so the feed does not shift when a turn starts or while typing; attached files or an error grow the dock */
.c-input { height: 128px; }
.c-input:has(.c-attached:not([hidden])), .c-input:has(#c-err:not(:empty)) { height: auto; min-height: 128px; }
.c-input { align-items: center; padding-inline: 16px; }
.c-input > * { width: 100%; max-width: 760px; }
.composer { margin: 0; }
.composer .c-row { background: var(--th-raised); border-color: var(--th-edge); border-radius: 14px; box-shadow: 0 6px 20px var(--th-shade); }
.c-input:has(.c-attached:not([hidden])), .c-input:has(#c-err:not(:empty)) { height: auto; min-height: 112px; }
</style>

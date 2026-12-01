<script setup lang="ts">
// The chat card's head: one row of chat tabs, branch, Push and Changes; under it, for a focused chat or helper, the way
// back. public/chat.js mounts it into #chat-head and fills `head` (useChatHead.ts) before each bump.
import { provide } from 'vue';
import { ChatDiffKey, ChatHeadKey, PanelKey } from '@/keys';
import { usePanel } from '@/composables/usePanel';
import { useChatHead } from '@/composables/useChatHead';
import { useChatDiffCount } from '@/composables/useDiffCounts';
import ChatTabs from './ChatHead/ChatTabs.vue';
import BranchChip from './ChatHead/BranchChip.vue';
import PushButton from './ChatHead/PushButton.vue';
import ChangesButton from './ChatHead/ChangesButton.vue';
import NewerNote from './ChatHead/NewerNote.vue';
import ParentLine from './ChatHead/ParentLine.vue';

const head = useChatHead();
provide(ChatHeadKey, head);
provide(ChatDiffKey, useChatDiffCount());
provide(PanelKey, usePanel());
</script>

<template>
    <h2 id="c-name" class="sr-only">{{ head.title.value }}</h2>
    <div class="ch-row">
        <ChatTabs />
        <NewerNote />
        <div v-show="!head.newer.value" class="ch-acts">
            <BranchChip />
            <PushButton />
            <ChangesButton />
        </div>
    </div>
    <ParentLine />
</template>

<style>
/* the host: the island lays out its own rows (styles.css still sizes .c-head for the old strip) */
#chat > #chat-head { height:auto; display:block; padding:0; border-bottom:1px solid var(--line-soft, var(--line)); }
#chat.off-main > #chat-head { background:none; }
</style>

<style scoped>
.ch-row { display:flex; flex-wrap:wrap; align-items:center; gap:6px 10px; padding:6px 12px; min-height:32px; }
.ch-acts { display:flex; align-items:center; gap:6px; flex:none; flex-wrap:wrap; margin-left:auto; }
</style>

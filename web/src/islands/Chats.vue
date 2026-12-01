<script setup lang="ts">
// The Chats slide-in (the chat head's "Chats · n helpers ›"): every chat of the project as a row with its state, the
// dots' legend, and the way back to the main chat.
import SlideIn from '@/components/SlideIn.vue';
import { useChatList } from '@/composables/useChatList';
import ChatLegend from './Chats/ChatLegend.vue';
import ChatListItem from './Chats/ChatListItem.vue';

const { rows, backToMain } = useChatList();
</script>

<template>
    <SlideIn name="chats" title="Chats">
        <ChatLegend />
        <ul class="cl-list">
            <ChatListItem v-for="r in rows" :key="r.id" :row="r" />
        </ul>
        <button type="button" class="cl-back" @click="backToMain">← Back to main chat</button>
    </SlideIn>
</template>

<style scoped>
.cl-list { margin: 12px 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 2px; }
.cl-back { padding: 8px 12px; border: 1px solid var(--line); border-radius: 8px; background: none; color: var(--fg); font: inherit; font-size: 13px; cursor: pointer; }
.cl-back:hover { background: var(--hover); }
</style>

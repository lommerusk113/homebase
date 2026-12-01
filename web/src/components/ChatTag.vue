<script setup lang="ts">
// What kind of chat a row or tab is: Main chat, Helper, Chat or Subagent, explained in its tooltip.
export type ChatKind = 'main' | 'helper' | 'chat' | 'subagent';

defineProps<{ kind: ChatKind }>();
const TAGS: Record<ChatKind, [string, string]> = {
    main: ['Main chat', 'Your main conversation; it starts and steers the helpers'],
    helper: ['Helper', 'A Claude working in its own copy of the code, started by your main chat'],
    chat: ['Chat', 'A separate conversation with Claude'],
    subagent: ['Subagent', 'A read-only Claude that looks things up for its chat; you can\'t message it'],
};
</script>

<template>
    <span class="chat-tag" :class="kind" :title="TAGS[kind][1]">{{ TAGS[kind][0] }}</span>
</template>

<style scoped>
.chat-tag { flex: none; display: inline-block; padding: 0 6px; border: 1px solid var(--line); border-radius: 999px; color: var(--muted); font-size: 11px; font-weight: 500; line-height: 18px; white-space: nowrap; }
.subagent { border-style: dashed; }
</style>

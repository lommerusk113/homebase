<script setup lang="ts">
// A quiet line at the very top of the transcript: the chat's title and branch. The feed stays bottom-anchored, so a
// short chat's empty space reads as its start; a long one scrolls it away.
import { FeedKey, useInjected } from '@/keys';
import { useChatHead } from '@/composables/useChatHead';

const { view } = useInjected(FeedKey);
const { title, branch } = useChatHead();
</script>

<template>
    <div v-if="view.rows.length && !view.head" class="f-title">{{ title }}<span v-if="branch" class="mono"> · {{ branch }}</span></div>
</template>

<style scoped>
#feed .f-title { margin:0 0 auto; padding:4px 0 12px; font-size:var(--fs-s); color:var(--muted); text-align:center; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
</style>

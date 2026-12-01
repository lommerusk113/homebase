<script setup lang="ts">
// Under the head of a focused chat or helper: the way back, and after an answer the next chat that waits on you.
import { ChatHeadKey, useInjected } from '@/keys';
import { sessionTopic } from '@/lib/board';

const { back, next, goBack, goNext } = useInjected(ChatHeadKey);
const title = (s: Session) => s.title || sessionTopic(s);
</script>

<template>
    <div class="ch-sub" :hidden="!back">
        <button id="c-back" class="c-back" type="button" :hidden="!back" @click="goBack">{{ back }}</button>
        <button id="c-next" class="c-back c-next" type="button" :hidden="!next" @click="goNext">{{ next ? `Next: ${title(next)} →` : '' }}</button>
    </div>
</template>

<style scoped>
.ch-sub { display:flex; flex-wrap:wrap; align-items:center; gap:4px 10px; padding:4px 12px 6px; }
</style>

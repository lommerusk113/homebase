<script setup lang="ts">
// Between the feed and the dock: the question Claude asks on its pane, a starting chat's startup question, and the info line.
import { provide } from 'vue';
import 'old/vendor/webawesome/components/button/button.js'; // defined before the first render, see Composer.vue
import { AskKey, BootKey, NoticeKey, SendKey } from '@/keys';
import { useAsk } from '@/composables/useAsk';
import { useBoot } from '@/composables/useBoot';
import { useNotice } from '@/composables/useNotice';
import { useSend } from '@/composables/useSend';
import AskCard from './Ask/AskCard.vue';
import BootCard from './Ask/BootCard.vue';
import InfoLine from './Ask/InfoLine.vue';

provide(AskKey, useAsk());
provide(BootKey, useBoot());
provide(NoticeKey, useNotice());
provide(SendKey, useSend());
</script>

<template>
    <AskCard />
    <BootCard />
    <InfoLine />
</template>

<style>
/* the pinned strip above the composer stays compact; the full card lives in the feed */
#ask.c-ask { margin-bottom: 6px; padding: 8px 12px 6px 16px; gap: 4px; max-height: 40vh; overflow: auto; }
#ask .c-ask-q { font-size: var(--fs-m); margin-bottom: 0; }
#ask .c-ask-detail { max-height: 8lh; }
#ask .c-term { font-size: var(--fs-s); }
</style>

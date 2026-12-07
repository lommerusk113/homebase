<script setup lang="ts">
// The chat's message list, mounted into the old page's #feed (chat.js), which stays the scrolling element.
import { provide } from 'vue';
import { FeedKey, ImagesKey, NewMarkerKey, OutboxKey, SendKey, UnfoldKey, UnreadKey } from '@/keys';
import { useFeed } from '@/composables/useFeed';
import { useImages } from '@/composables/useImages';
import { useNewMarker } from '@/composables/useNewMarker';
import { useOutbox } from '@/composables/useOutbox';
import { useSend } from '@/composables/useSend';
import { useUnfold } from '@/composables/useUnfold';
import { useUnread } from '@/composables/useUnread';
import FeedPlace from './Feed/FeedPlace.vue';
import FeedHead from './Feed/FeedHead.vue';
import FeedTitle from './Feed/FeedTitle.vue';
import FeedItem from './Feed/FeedItem.vue';
import FeedSkeleton from './Feed/FeedSkeleton.vue';
import NoChat from './Feed/NoChat.vue';

defineProps<{ scroller: HTMLElement }>();
const feed = useFeed(), { view } = feed;

provide(FeedKey, feed);
provide(ImagesKey, useImages());
provide(NewMarkerKey, useNewMarker());
provide(OutboxKey, useOutbox());
provide(SendKey, useSend());
provide(UnfoldKey, useUnfold());
provide(UnreadKey, useUnread());
</script>

<template>
    <FeedPlace :scroller="scroller">
        <FeedTitle />
        <FeedHead />
        <FeedItem v-for="row in view.rows" :key="row.key" :row="row" />
        <FeedSkeleton v-if="view.loading" />
        <NoChat v-else-if="view.none" />
        <div v-if="view.welcome" class="welcome">{{ view.welcome }}</div>
    </FeedPlace>
</template>

<style>
/* the transcript: one centred column, at most 760px wide, in the wide chat */
#feed.c-feed { padding-inline:max(16px, calc((100% - 760px) / 2)); padding-bottom:28px; gap:14px; }
/* design type sizes: Claude's replies 16px, your messages 15px */
#feed .bubble.assistant { font-size:16px; } #feed .bubble.user { font-size:15px; }
#feed .bubble .body { font-size:inherit; }
</style>

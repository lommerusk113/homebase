<script setup lang="ts">
// One open issue: its state, title and MRs; a click (or Enter, keys.js) opens it to the description and "Send to chat".
import { computed } from 'vue';
import { ago } from '@/lib/time';
import { STATES, shortTitle } from '@/lib/issues';
import { forgeMark } from '@/lib/forge';
import { cannedLabel } from '@/lib/canned';
import { IssuesKey, useInjected } from '@/keys';
import type { Card } from '@/composables/useIssues';
import PrChip from '@/components/PrChip.vue';
import CiPill from '@/components/CiPill.vue';
import IssueStart from './IssueStart.vue';
import IssueMore from './IssueMore.vue';

const props = defineProps<{ card: Card }>();

const { ms, words, openIid, starting, workOn, toggle, message } = useInjected(IssuesKey);

const open = computed(() => openIid.value === props.card.iid);
const work = computed(() => workOn(props.card));
// what the a key confirms and sends, through the card's .act-btn; nothing when a chat already works on it
const msg = computed(() => (work.value ? undefined : message(props.card)));
// "in progress" for a work item on it or the chat Homebase started on it (issueWork: never a chat that merely named it)
const state = computed(() => (work.value ? STATES.doing : starting(props.card) ? 'starting…' : STATES[props.card.st]));
</script>

<template>
    <article
        class="card"
        :class="[card.st, { open }]"
        :data-key="`issue:${card.iid}`"
        :data-url="card.url"
        :data-msg="msg"
        :data-label="msg && cannedLabel(msg)"
        :aria-expanded="open"
        :title="open ? undefined : card.title"
        @click="toggle(card)"
    >
        <div class="top">
            <span class="mono">#{{ card.iid }}</span><span v-if="card.repo && card.forge" class="chip" :title="`${forgeMark([card.forge]).title}: ${card.repo}`">{{ forgeMark([card.forge]).text }} {{ card.repo }}</span><span class="st">{{ state }}</span><span class="age" :title="card.updated ? `Updated ${new Date(card.updated).toLocaleString()}` : undefined">{{ card.updated ? ago(Date.parse(card.updated)) : '' }}</span>
        </div>
        <div class="tt">{{ open ? card.title : shortTitle(card.title, ms?.title ?? '') }}</div>
        <small v-if="ms?.mine && card.milestoneTitle" class="is-ms">⚑ {{ card.milestoneTitle }}</small>
        <div class="ft">
            <template v-for="mr in card.mrs" :key="mr.iid"><PrChip :pr="mr.url" /><CiPill :pipeline="mr.pipeline" /></template>
            <span v-if="!card.mrs.length" class="chip">no {{ words.mr }}</span>
            <IssueStart v-if="!card.repo && !open && (card.st === 'todo' || card.st === 'free')" :card />
        </div>
        <IssueMore v-if="open" :card />
    </article>
</template>

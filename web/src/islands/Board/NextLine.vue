<script setup lang="ts">
// "Next: <step>" under the title, after the project (all-projects board) and the milestone (none picked). A running agent's line says what it does now, and how long it has been on that
// step once that's a minute or more. The text always starts at the cell's left edge; the comment badge sits after it and the ellipsis cuts the text, not the badge.
import { ago } from '@/lib/time';
import { CommentsKey, ItemKey, ProjectKey, SentMarksKey, WorkItemsKey, useInjected } from '@/keys';
import CommentBadge from './CommentBadge.vue';

const item = useInjected(ItemKey);
const { fresh } = useInjected(CommentsKey);
const { noReply } = useInjected(SentMarksKey);
const { project } = useInjected(ProjectKey);
const { tagsMilestone } = useInjected(WorkItemsKey);

function text(x: WorkItem) {

    const live = x.agentStatus === 'running' && x.column === 'doing', stepFor = live && x.stepAt ? ago(x.stepAt) : 'now';
    const n = fresh(x).length;

    return `${live ? 'Now' : 'Next'}: ${x.next}${stepFor === 'now' ? '' : ` · for ${stepFor}`}${n ? ` · ${n} new comment${n === 1 ? '' : 's'}` : ''}`;
}
</script>

<template>
    <small class="next nl" :title="item.state?.reason"><span class="nl-text"><template v-if="project === 'all'"><span class="s-proj">{{ item.project }}</span>{{ ' · ' }}</template><span v-if="item.milestone && tagsMilestone()" class="ms-tag" :title="`Milestone: ${item.milestone.title}`">⚑ {{ item.milestone.title }}{{ ' · ' }}</span><span v-if="noReply(item)" class="no-reply">{{ 'No reply yet — check the chat · ' }}</span>{{ text(item) }}</span><CommentBadge v-if="item.comments?.count" /></small>
</template>

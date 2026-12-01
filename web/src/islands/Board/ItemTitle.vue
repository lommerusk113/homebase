<script setup lang="ts">
// The row's title: its state dot and chat kind, after its project on the all-projects board and its milestone when none
// is picked; "stuck?" when its running helper went quiet.
import { computed } from 'vue';
import { itemDot } from '@/lib/rows';
import { ItemKey, ProjectKey, WorkItemsKey, useInjected } from '@/keys';
import StateDot from '@/components/StateDot.vue';
import ChatTag from '@/components/ChatTag.vue';
import StuckHint from './StuckHint.vue';

const item = useInjected(ItemKey);
const { project } = useInjected(ProjectKey);
const { tagsMilestone } = useInjected(WorkItemsKey);
const kind = computed(() => (item.value.helperSession ? 'helper' : item.value.agentId ? 'subagent' : null));
</script>

<template>
    <b :title="item.firstTitle ? `Started as: ${item.firstTitle}` : undefined"><StateDot :state="itemDot(item)" class="row-dot" /><ChatTag v-if="kind" :kind="kind" class="row-tag" /><template v-if="project === 'all'"><span class="s-proj">{{ item.project }}</span>{{ ' ' }}</template><span v-if="item.milestone && tagsMilestone()" class="chip ms-tag" :title="`Milestone: ${item.milestone.title}`">⚑ {{ item.milestone.title }}</span>{{ item.title }}<template v-if="item.manual">{{ ' ' }}<span class="chip" title="Manual mode: you drive this chat, no helpers">manual</span></template><template v-if="item.checks">{{ ' ' }}<span class="chip" :title="`Check commands, last run ${new Date(item.checks.at).toLocaleTimeString()}`">checks {{ { pass: '✓', fail: '✗', running: '…' }[item.checks.state] }}</span></template><StuckHint v-if="item.agentStatus === 'running'" :at="item.stepAt ?? item.updated" /></b>
</template>

<style scoped>
.row-dot { margin-right: 8px; vertical-align: middle; }
.row-tag { margin-right: 6px; vertical-align: 1px; }
</style>

<script setup lang="ts">
// The row's title: its state dot and chat kind (the title text ellipsizes, its tags never: styles.css .tline); "stuck?" when its running helper went quiet. Project and milestone are
// on the Next line (NextLine.vue), so the title keeps the room.
import { computed } from 'vue';
import { itemDot } from '@/lib/rows';
import { ItemKey, useInjected } from '@/keys';
import StateDot from '@/components/StateDot.vue';
import ChatTag from '@/components/ChatTag.vue';
import StuckHint from './StuckHint.vue';

const item = useInjected(ItemKey);
const kind = computed(() => (item.value.helperSession ? 'helper' : item.value.agentId ? 'subagent' : null));
</script>

<template>
    <b class="tline" :title="item.firstTitle ? `Started as: ${item.firstTitle}` : undefined"><StateDot :state="itemDot(item)" class="row-dot" /><ChatTag v-if="kind" :kind="kind" class="row-tag" /><bdi>{{ item.title }}</bdi><template v-if="item.manual">{{ ' ' }}<span class="chip" title="Manual mode: you drive this chat, no helpers">manual</span></template><template v-if="item.checks">{{ ' ' }}<span class="chip" :title="`Check commands, last run ${new Date(item.checks.at).toLocaleTimeString()}`">checks {{ { pass: '✓', fail: '✗', running: '…' }[item.checks.state] }}</span></template><StuckHint v-if="item.agentStatus === 'running'" :at="item.stepAt ?? item.updated" /></b>
</template>

<style scoped>
.row-dot { margin-right: 8px; vertical-align: middle; }
.row-tag { margin-right: 6px; vertical-align: 1px; }
</style>

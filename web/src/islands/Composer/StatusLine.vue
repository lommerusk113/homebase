<script setup lang="ts">
// The working band above the box: what Claude is doing (spinner, step, elapsed) with "Stop this turn" while it works;
// the other states (asking, stuck, error, idle) keep the same line, quieter.
import { watch } from 'vue';
import { ChatActionsKey, StatusKey, useInjected } from '@/keys';
import { announce } from '@/lib/page';
import ConfirmStop from '@/components/ConfirmStop.vue';

const { status, needsAnswer, jumpToNeeds, NEEDS_ANSWER } = useInjected(StatusKey);
const { confirm, stopTurn } = useInjected(ChatActionsKey);

// the line itself is no live region: a working chat's step changes would be read out all day
watch(() => status.value.kind, kind => {
    if (kind === 'error' || kind === 'stuck') {
        announce(status.value.text);
    }
});
</script>

<template>
    <div class="c-status" :class="status.kind" id="status">
        <span class="pulse"></span>
        <span id="status-text">
            <template v-if="needsAnswer"><button class="show" type="button" @click="jumpToNeeds">{{ NEEDS_ANSWER }}</button>{{ status.text.slice(NEEDS_ANSWER.length) }}</template>
            <template v-else>{{ status.text }}</template>
        </span>
        <button class="c-compact" id="status-restart" type="button" :hidden="status.kind !== 'stuck'" @click="confirm('restart')">Restart chat</button>
        <ConfirmStop v-if="status.kind === 'working'" id="stop-turn" class="c-stop" label="Stop this turn" question="Stop this turn?" @stop="stopTurn" />
    </div>
</template>

<style>
/* "Claude needs your answer" is the ask card's job (and the feed's pill): no line of its own above the box */
.c-status.asking, .c-status.idle:has(#status-text .show) { visibility: hidden; } /* hidden, not removed: the dock keeps its height */
/* the working band: its own small raised strip above the box (design: band) */
.c-status.working { height: 30px; margin-bottom: 10px; padding: 0 4px 0 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--th-raised); color: var(--fg); font-size: 13px; }
.c-status { margin-top: 0; } /* not the page's .error rule: the dock must keep its height */
.c-status .c-stop { margin-left: auto; }
.c-status.working .pulse { width: 10px; height: 10px; border-radius: 50%; border: 2px solid var(--c); border-top-color: transparent; background: none; animation: hb-spin .8s linear infinite; }
@keyframes hb-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .c-status.working .pulse { animation: none !important; } }
</style>

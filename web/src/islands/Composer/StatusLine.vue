<script setup lang="ts">
// The working band above the box: what Claude is doing (spinner, step, elapsed) with "Stop this turn" while it works;
// the other states (asking, stuck, error, idle) keep the same line, quieter.
import { ref, watch } from 'vue';
import { ChatActionsKey, StatusKey, useInjected } from '@/keys';
import { announce } from '@/lib/page';

const { status, needsAnswer, jumpToNeeds, NEEDS_ANSWER } = useInjected(StatusKey);
const { confirm, stopTurn } = useInjected(ChatActionsKey);
const stopping = ref(false);

// the line itself is no live region: a working chat's step changes would be read out all day
watch(() => status.value.kind, kind => {
    stopping.value = false;
    if (kind === 'error' || kind === 'stuck') {
        announce(status.value.text);
    }
});

function stop() {
    stopping.value = false;
    stopTurn();
}
</script>

<template>
    <div class="c-status" :class="status.kind" id="status">
        <span class="pulse"></span>
        <span id="status-text">
            <template v-if="needsAnswer"><button class="show" type="button" @click="jumpToNeeds">{{ NEEDS_ANSWER }}</button>{{ status.text.slice(NEEDS_ANSWER.length) }}</template>
            <template v-else>{{ status.text }}</template>
        </span>
        <button class="c-compact" id="status-restart" type="button" :hidden="status.kind !== 'stuck'" @click="confirm('restart')">Restart chat</button>
        <span class="c-stop" v-if="status.kind === 'working'">
            <template v-if="stopping">
                Stop this turn?
                <button class="c-compact danger" id="stop-go" type="button" @click="stop">Stop</button>
                <button class="c-compact" type="button" @click="stopping = false">Cancel</button>
            </template>
            <button v-else class="c-compact" id="stop-turn" type="button" @click="stopping = true">Stop this turn</button>
        </span>
    </div>
</template>

<style>
.c-status.working { border-radius: var(--r-m) var(--r-m) 0 0; background: color-mix(in srgb, var(--c-doing) 12%, transparent); }
.c-status .c-stop { margin-left: auto; display: flex; gap: 8px; align-items: center; color: var(--muted); }
.c-status .c-compact.danger { color: var(--c-danger); }
.c-status.working .pulse { width: 10px; height: 10px; border-radius: 50%; border: 2px solid var(--c); border-top-color: transparent; background: none; animation: hb-spin .8s linear infinite; }
@keyframes hb-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .c-status.working .pulse { animation: none !important; } }
</style>

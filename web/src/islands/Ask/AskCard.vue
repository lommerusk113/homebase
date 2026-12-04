<script setup lang="ts">
// The "Claude is asking" card: the question, a permission prompt's command or diff (its first lines and "+N more
// lines"), an option per button, and the tmux command as the way out when there are no buttons (else behind a toggle).
import { computed, ref, watch } from 'vue';
import { AskKey, SendKey, useInjected } from '@/keys';
import { announce } from '@/lib/page';
import { splitQuestion } from '@/lib/chat';
import RichText from '@/components/RichText.vue';
import CardOptions from './CardOptions.vue';
import TerminalCommand from './TerminalCommand.vue';

const DETAIL_LINES = 6;
const { card, shown, dismiss } = useInjected(AskKey);
const { showError } = useInjected(SendKey);
const all = ref(false), terminal = ref(false);
const lines = computed(() => (card.value?.detail ? card.value.detail.split('\n') : []));
const rest = computed(() => lines.value.length - DETAIL_LINES);
const asked = computed(() => splitQuestion(card.value?.question ?? ''));
const discuss = () => card.value?.discuss?.().catch((e: Error) => showError(e.message));

watch(card, c => {
    all.value = terminal.value = false;
    if (c) {
        announce(`Claude is asking: ${c.question}`);
    }
});
</script>

<template>
    <div class="c-note c-ask" :class="{ risky: card?.risky }" id="ask" :hidden="!shown">
        <div class="c-ask-head">
            <span class="c-ask-label">{{ card?.helper ? 'A background helper is asking' : 'Claude is asking' }}</span>
            <span v-if="card?.work" class="c-ask-work" :title="card.work">{{ card.work }}</span>
            <span v-if="card?.topic" class="c-ask-topic" title="Topic">{{ card.topic }}</span>
        </div>
        <RichText class="c-ask-q" id="ask-q" role="heading" aria-level="3" :text="asked.q" inline />
        <RichText v-if="asked.why" class="c-ask-why" id="ask-why" :text="asked.why" inline />
        <pre class="c-ask-detail mono" id="ask-detail" :hidden="!lines.length">{{ (all ? lines : lines.slice(0, DETAIL_LINES)).join('\n') }}</pre>
        <wa-button size="s" appearance="plain" class="c-ask-more" id="ask-more" :hidden="all || rest <= 0" @click="all = true">+{{ rest }} more line{{ rest === 1 ? '' : 's' }}</wa-button>
        <CardOptions id="ask-opts" :card="card" />
        <div class="c-term">
            <wa-button size="s" appearance="plain" id="ask-discuss" title="Picks Claude's Chat about this: Claude drops the question and asks what to talk about" :hidden="!card?.discuss" @click="discuss">Discuss first</wa-button>
            <wa-button size="s" appearance="plain" id="ask-dismiss" title="Sends Esc: Claude moves on without an answer" @click="dismiss">Skip question</wa-button>
            <wa-button size="s" appearance="plain" id="ask-term-toggle" :aria-expanded="String(terminal)" aria-controls="ask-term" :hidden="!card?.answer" @click="terminal = !terminal">Answer in Claude's terminal</wa-button>
            <span class="c-ask-or">· or type below</span>
        </div>
        <div class="c-term" id="ask-term" :hidden="!!card?.answer && !terminal">In a terminal, run <TerminalCommand id="ask-cmd" :tmux="card?.tmux" :stream="card?.stream" /></div>
    </div>
</template>

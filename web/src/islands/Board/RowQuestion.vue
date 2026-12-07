<script setup lang="ts">
// The question of the chat a Needs you row stands for (sid): its options as compact answer buttons, three at most (useRowQuestion).
// reserve: the row waits on a reply, so the line's height is held before its options arrive and the board below does not jump.
import { toRef } from 'vue';
import { useRowQuestion } from '@/composables/useRowQuestion';
import OptButton from '@/components/OptButton.vue';

const props = defineProps<{ sid: string | null | undefined; reserve?: boolean }>();
const SHOWN = 3;
const { question, picked, answer } = useRowQuestion(toRef(() => props.sid));
</script>

<template>
    <span v-if="question?.options.length || reserve" class="row-q" @click.stop>
        <template v-if="question?.options.length">
            <OptButton v-for="(label, n) in question.options.slice(0, SHOWN)" :key="n" compact :label="label" :n="n" :desc="question.descriptions[n] || undefined" :disabled="picked !== null" :loading="picked === n" @click="answer(n)" />
            <small v-if="question.options.length > SHOWN" class="row-q-more">{{ `+${question.options.length - SHOWN} more in chat` }}</small>
        </template>
    </span>
</template>

<style>
.row-q { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 6px; min-height: 28px; }
.row-q-more { color: var(--muted); font-size: var(--fs-s); }
</style>

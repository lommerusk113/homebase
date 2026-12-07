<script setup lang="ts">
// The question of the chat a Needs you row stands for (sid): its options as answer buttons (useRowQuestion).
import { toRef } from 'vue';
import { useRowQuestion } from '@/composables/useRowQuestion';
import OptButton from '@/components/OptButton.vue';

const props = defineProps<{ sid: string | null | undefined }>();
const { question, picked, answer } = useRowQuestion(toRef(() => props.sid));
</script>

<template>
    <span v-if="question?.options.length" class="row-q" @click.stop>
        <OptButton v-for="(label, n) in question.options" :key="n" :label="label" :n="n" :desc="question.descriptions[n] || undefined" :disabled="picked !== null" :loading="picked === n" @click="answer(n)" />
    </span>
</template>

<style>
.row-q { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
</style>

<script setup lang="ts">
// A headless helper's question on its Needs you row: its options as answer buttons (useRowQuestion).
import { ItemKey, useInjected } from '@/keys';
import { useRowQuestion } from '@/composables/useRowQuestion';
import OptButton from '@/components/OptButton.vue';

const { question, picked, answer } = useRowQuestion(useInjected(ItemKey));
</script>

<template>
    <span v-if="question?.options.length" class="row-q" @click.stop>
        <OptButton v-for="(label, n) in question.options" :key="n" :label="label" :n="n" :desc="question.descriptions[n] || undefined" :disabled="picked !== null" :loading="picked === n" @click="answer(n)" />
    </span>
</template>

<style>
.row-q { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
</style>

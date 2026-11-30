<script setup lang="ts">
// The command that opens a chat's terminal, with a Copy button.
import { computed, ref } from 'vue';

defineOptions({ inheritAttrs: false });
const props = defineProps<{ tmux?: string; stream?: boolean }>();
// a stream helper has no tmux until it is stepped into: `homebase helper tmux` does that and prints the attach command
const command = computed(() => (props.stream ? `homebase helper tmux ${(props.tmux ?? '').replace(/^cc-/, '')}` : `tmux attach -t ${props.tmux ?? ''}`));
const copied = ref(false);

async function copy() {
    await navigator.clipboard.writeText(command.value);
    copied.value = true;
    setTimeout(() => { copied.value = false; }, 1500);
}
</script>

<template>
    <code class="mono" v-bind="$attrs">{{ command }}</code>
    <wa-button size="s" appearance="plain" class="c-copy" @click="copy">{{ copied ? 'Copied' : 'Copy' }}</wa-button>
</template>

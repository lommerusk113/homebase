<script setup lang="ts">
// Stop on a helper that runs in its own chat: closes it after a "Stop helper?" confirm. The tooltip says how to watch it in tmux.
import { ItemKey, useInjected } from '@/keys';
import { useHelperStop } from '@/composables/useHelperStop';
import ConfirmStop from '@/components/ConfirmStop.vue';

const item = useInjected(ItemKey);
const { attachHint, stop } = useHelperStop();
</script>

<template>
    <ConfirmStop class="stop-btn" :tip="attachHint(item)" @stop="stop(item)" />
</template>

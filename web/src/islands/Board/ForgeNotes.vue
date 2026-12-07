<script setup lang="ts">
// What is wrong with a forge, as a callout: Retry (the r key's refresh) and, when a login is due, the command to copy.
import { ref } from 'vue';
import { ForgeNotesKey, useInjected } from '@/keys';

const { notes, retry } = useInjected(ForgeNotesKey);
const copied = ref('');

async function copy(cmd: string) {
    await navigator.clipboard.writeText(cmd);
    copied.value = cmd;
    setTimeout(() => { copied.value = ''; }, 1500);
}
</script>

<template>
    <div v-for="n in notes" :key="n.text" :class="['forge-note', n.err && 'err']" role="status">
        <span class="fn-text">{{ n.text }}</span>
        <span v-if="n.err" class="fn-acts">
            <button v-if="n.cmd" type="button" class="fn-btn" :title="`Copy ${n.cmd}`" @click="copy(n.cmd)"><code>{{ n.cmd }}</code> {{ copied === n.cmd ? 'Copied' : 'Copy' }}</button>
            <button type="button" class="fn-btn" title="Refresh from the forge (r)" @click="retry">Retry</button>
        </span>
    </div>
</template>

<script setup lang="ts">
// "New session started in …": a newer main chat in this project, offered, never switched to on its own.
import { ChatHeadKey, useInjected } from '@/keys';

const { newer, switchNewer } = useInjected(ChatHeadKey);
</script>

<template>
    <span id="newer" class="c-newer" role="status" :hidden="!newer" :title="newer ? `New session started in ${newer.project}` : undefined">
        <span id="newer-text">{{ newer ? `New session started in ${newer.project} · ` : '' }}</span>
        <button id="newer-go" class="show" type="button" aria-label="Switch to the new session" @click="switchNewer"><span class="n-word">Switch</span><span class="n-icon" aria-hidden="true">↗</span></button>
    </span>
</template>

<style scoped>
.n-icon { display: none; }
@media (max-width: 640px) {
    #newer-text, .n-word { display: none; }
    .n-icon { display: inline; }
}
</style>

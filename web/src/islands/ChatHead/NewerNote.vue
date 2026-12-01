<script setup lang="ts">
// "New session started in …": a newer main chat in this project, offered, never switched to on its own.
import { ChatHeadKey, useInjected } from '@/keys';

const { newer, switchNewer } = useInjected(ChatHeadKey);
</script>

<template>
    <span id="newer" class="c-newer" role="status" :hidden="!newer">
        <span id="newer-text">{{ newer ? `New session started in ${newer.project} · ` : '' }}</span>
        <button id="newer-go" class="show" type="button" @click="switchNewer">Switch</button>
    </span>
</template>

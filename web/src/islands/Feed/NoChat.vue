<script setup lang="ts">
// No session yet: the two ways to get one open the same dialogs as the projects dialog's buttons; a chat that aged off the board can be resumed.
import { onMounted } from 'vue';
import { openNewProject } from '@/composables/useNewProject';
import { useLastChat } from '@/composables/useLastChat';

const { last, busy, error, age, load, resume } = useLastChat();
onMounted(load);
</script>

<template>
    <div class="welcome">
        <h2>No chat yet</h2>
        <div v-if="last">Last chat was {{ age() }} ago in {{ last.project }}, so it is off the board.</div>
        <div v-else>Open a project folder to start Claude in it, or begin a new project.</div>
        <div v-if="error" class="nochat-err">{{ error }}</div>
        <div class="nochat-acts">
            <wa-button v-if="last" size="m" appearance="accent" variant="brand" :disabled="busy" @click="resume">Resume last chat</wa-button>
            <wa-button size="m" appearance="outlined" variant="success" @click="openNewProject('open')">Open a folder</wa-button>
            <wa-button size="m" appearance="outlined" variant="brand" @click="openNewProject()">New project</wa-button>
        </div>
    </div>
</template>

<style>
.welcome .nochat-acts { display:flex; gap:8px; justify-content:center; margin-top:14px; }
.welcome .nochat-acts wa-button { margin-top:0; }
.welcome .nochat-err { margin-top:8px; color:var(--bad, #c0392b); }
</style>

<script setup lang="ts">
// No session yet: the two ways to get one open the same dialogs as the projects dialog's buttons.
import { openNewProject } from '@/composables/useNewProject';
</script>

<template>
    <div class="welcome">
        <h2>No chat yet</h2>
        <div>Open a project folder to start Claude in it, or begin a new project.</div>
        <div class="nochat-acts">
            <wa-button size="m" appearance="accent" variant="success" @click="openNewProject('open')">Open a folder</wa-button>
            <wa-button size="m" appearance="outlined" variant="brand" @click="openNewProject()">New project</wa-button>
        </div>
    </div>
</template>

<style>
.welcome .nochat-acts { display:flex; gap:8px; justify-content:center; margin-top:14px; }
.welcome .nochat-acts wa-button { margin-top:0; }
</style>

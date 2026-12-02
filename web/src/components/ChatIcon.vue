<script setup lang="ts">
// The quiet "Open chat" link on a board row that has a conversation behind it; the row decides what opening it does.
// <component :is>, so Vue takes wa-button for the custom element it is; .attr, as DiffIcon does.
</script>

<template>
    <component :is="'wa-button'" class="step-in" :size.attr="'s'" :appearance.attr="'plain'" aria-label="Open chat" :title.attr="'Open chat'" @click.stop>
        Open chat
    </component>
</template>

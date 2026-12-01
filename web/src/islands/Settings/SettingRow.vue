<script setup lang="ts">
defineProps<{ title: string; hint: string }>();
</script>

<template>
    <section class="flex flex-col gap-2">
        <h3 class="m-0 text-sm font-semibold">{{ title }}</h3>
        <p class="m-0 text-xs" style="color: var(--muted)">{{ hint }}</p>
        <div><slot /></div>
    </section>
</template>

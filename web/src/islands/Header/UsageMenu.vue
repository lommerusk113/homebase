<script setup lang="ts">
// The usage chip and its popover; closes on an outside click or Esc.
import { ref, useTemplateRef } from 'vue';
import { useEventListener } from '@vueuse/core';
import UsageRing from './UsageRing.vue';
import UsagePopover from './UsagePopover.vue';

const open = ref(false);
const box = useTemplateRef('box');

useEventListener(document, 'click', e => { if (open.value && box.value && !e.composedPath().includes(box.value)) { open.value = false; } });
useEventListener(document, 'keydown', e => { if (open.value && e.key === 'Escape') { open.value = false; } });
</script>

<template>
    <span ref="box" class="relative inline-flex">
        <UsageRing :open="open" @toggle="open = !open" />
        <UsagePopover v-if="open" />
    </span>
</template>

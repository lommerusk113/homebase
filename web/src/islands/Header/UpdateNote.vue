<script setup lang="ts">
// The "1 update" pill: "Homebase was updated — Reload server" / "Page updated — Refresh" (the text is in the tooltip,
// the action beside it); phones show only the button (styles.css).
import { UpdateKey, useInjected } from '@/keys';

const { shown, reloading, text, action, apply } = useInjected(UpdateKey);
</script>

<template>
    <span id="updated" class="updated" role="status" :title="reloading ? text : `${text} ${action}`" :hidden="!shown"><span class="upd-dot" aria-hidden="true"></span><span id="updated-text">{{ reloading ? text : '1 update' }}</span> <button id="updated-go" class="show" type="button" :hidden="reloading" @click="apply">{{ action }}</button></span>
</template>

<style scoped>
.updated { margin-left:0; padding:2px 10px; border:1px solid var(--line); border-radius:999px; }
.upd-dot { display:inline-block; width:7px; height:7px; margin-right:6px; border-radius:50%; background:var(--th-brand); }
</style>

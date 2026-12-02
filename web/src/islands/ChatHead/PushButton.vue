<script setup lang="ts">
// The shown chat's unpushed commits and, where the server allows it, Push; its last git error next to it.
import { ChatHeadKey, useInjected } from '@/keys';

const { branch, unpushed, canPush, pushing, pushErr, pushNow } = useInjected(ChatHeadKey);
</script>

<template>
    <!-- with Push the count is on the button ("Push 2 commits"); without it (a work repo's default branch) it is the badge -->
    <span id="c-unpushed" class="ch-unpushed" :hidden="!(unpushed > 0) || canPush">{{ unpushed }} unpushed</span>
    <button id="c-push" class="ch-btn" type="button" :title="`Push ${branch} to origin`" :hidden="!canPush"
            :disabled="pushing" @click="pushNow">{{ pushing ? 'Pushing…' : `Push ${unpushed} ${unpushed === 1 ? 'commit' : 'commits'}` }}</button>
    <span id="c-push-err" class="ch-err" :title="pushErr" :hidden="!pushErr">{{ pushErr }}</span>
</template>

<style scoped>
.ch-unpushed { font-size:12px; color:var(--muted); white-space:nowrap; }
.ch-btn { height:28px; padding:0 12px; border-radius:8px; font-size:12px; font-weight:600; color:var(--fg); background:color-mix(in srgb, var(--fg) 9%, transparent); white-space:nowrap; }
.ch-btn:hover:not(:disabled) { background:color-mix(in srgb, var(--fg) 15%, transparent); }
.ch-btn:disabled { cursor:default; color:var(--muted); }
.ch-btn:focus-visible { outline:2px solid var(--accent); outline-offset:1px; }
.ch-err { max-width:240px; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12px; color:var(--c-warn); }
@media (max-width: 900px) { .ch-btn { height:44px; } }
</style>

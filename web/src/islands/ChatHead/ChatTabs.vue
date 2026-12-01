<script setup lang="ts">
// The main chat's tab and, when one is open, the focused chat's or helper's; every other chat is in the Chats panel.
import { ChatHeadKey, useInjected } from '@/keys';

const { tabs, helpers, pick } = useInjected(ChatHeadKey);

const TAG = { main: 'Main chat', helper: 'Helper', chat: 'Chat' } as const;
const TIP = {
    main: 'The chat you talk to; it starts helpers',
    helper: 'A chat the main chat started for one task, in its own branch',
    chat: 'Another chat in this project',
} as const;
</script>

<template>
    <nav class="ch-tabs" aria-label="Chats">
        <button v-for="t in tabs" :key="t.id" class="ch-tab" type="button" :aria-current="t.current ? 'page' : undefined"
                :title="t.name" @click="pick(t)">
            <span class="ch-tab-name">{{ t.name }}</span>
            <span class="ch-tag" :title="TIP[t.kind]">{{ TAG[t.kind] }}</span>
        </button>
        <span v-if="helpers" class="ch-more">{{ helpers }} {{ helpers === 1 ? 'helper' : 'helpers' }}</span>
    </nav>
</template>

<style scoped>
.ch-tabs { display:flex; align-items:center; gap:4px; min-width:0; flex:1 1 200px; overflow:hidden; }
.ch-tab { flex:0 1 auto; min-width:0; max-width:240px; height:30px; display:inline-flex; align-items:center; gap:7px; padding:0 10px; border:1px solid transparent; border-radius:8px; font-size:13px; font-weight:500; color:var(--muted); white-space:nowrap; }
.ch-tab:hover { color:var(--fg); background:var(--hover); }
.ch-tab[aria-current=page] { font-weight:600; color:var(--fg); border-color:var(--accent); background:var(--accent-bg); }
.ch-tab:focus-visible, .ch-more:focus-visible { outline:2px solid var(--accent); outline-offset:1px; }
.ch-tab-name { min-width:0; overflow:hidden; text-overflow:ellipsis; }
.ch-tag { flex:none; padding:0 6px; border:1px solid var(--line); border-radius:4px; font-size:11px; font-weight:500; color:var(--muted); }
.ch-more { flex:none; padding:0 10px; font-size:13px; color:var(--muted); white-space:nowrap; }
@media (max-width: 900px) { .ch-tab { height:44px; } }
</style>

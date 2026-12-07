<script setup lang="ts">
// The main chat's tab, its open feature chats' tabs and, when one is open, the focused chat's or helper's; every chat is in the Chats panel.
import { ChatHeadKey, PanelKey, useInjected } from '@/keys';
import StateDot from '@/components/StateDot.vue';
import ChatTag from '@/components/ChatTag.vue';
import FeatureStart from './FeatureStart.vue';

const { tabs, helpers, subagents, pick } = useInjected(ChatHeadKey);
const panel = useInjected(PanelKey);
</script>

<template>
    <nav class="ch-tabs" aria-label="Chats">
        <button v-for="t in tabs" :key="t.id" class="ch-tab" type="button" :aria-current="t.current ? 'page' : undefined"
                :title="`${t.name} · ${t.kind}`" @click="pick(t)">
            <StateDot :state="t.state" />
            <span class="ch-tab-name">{{ t.name }}</span>
            <ChatTag :kind="t.kind" />
        </button>
        <button id="c-chats" class="ch-more" type="button" @click="panel.open('chats')">
            Chats<template v-if="helpers"> · {{ helpers }} {{ helpers === 1 ? 'helper' : 'helpers' }}</template><template v-if="subagents"> · {{ subagents }} {{ subagents === 1 ? 'subagent' : 'subagents' }}</template> ›
        </button>
        <FeatureStart />
    </nav>
</template>

<style scoped>
.ch-tabs { display:flex; align-items:center; gap:4px; min-width:0; flex:1 1 200px; overflow:hidden; }
.ch-tab { flex:0 1 auto; min-width:0; max-width:240px; height:30px; display:inline-flex; align-items:center; gap:7px; padding:0 10px; border:1px solid transparent; border-radius:8px; font-size:13px; font-weight:500; color:var(--muted); white-space:nowrap; }
.ch-tab:hover, .ch-more:hover { color:var(--fg); background:var(--hover); }
.ch-tab[aria-current=page] { font-weight:600; color:var(--fg); border-color:var(--accent); background:var(--accent-bg); }
.ch-tab:focus-visible, .ch-more:focus-visible { outline:2px solid var(--accent); outline-offset:1px; }
.ch-tab-name { min-width:0; overflow:hidden; text-overflow:ellipsis; }
.ch-more { flex:none; height:30px; padding:0 10px; border-radius:8px; font-size:13px; color:var(--muted); white-space:nowrap; }
@media (max-width: 900px) { .ch-tab, .ch-more { height:44px; } }
@media (max-width: 640px) { .ch-tab :deep(.chat-tag) { display:none; } .ch-tab { padding:0 8px; } } /* the kind is in the tooltip's place on a phone: the title gets the room */
</style>

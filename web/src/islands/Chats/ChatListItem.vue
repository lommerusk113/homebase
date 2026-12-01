<script setup lang="ts">
// One chat in the Chats slide-in, as a board row: dot, kind, name, then "state · what · age" (exact time as tooltip); click opens it.
import { ago } from '@/lib/time';
import StateDot from '@/components/StateDot.vue';
import ChatTag from '@/components/ChatTag.vue';
import StuckHint from '../Board/StuckHint.vue';
import type { ChatListRow } from '@/composables/useChatList';

defineProps<{ row: ChatListRow }>();
</script>

<template>
    <li>
        <button type="button" class="cl-row" :class="{ nested: row.depth }" :data-chat="row.id" @click="row.open">
            <span class="cl-top"><StateDot :state="row.state" /><ChatTag :kind="row.kind" /><bdi class="cl-name">{{ row.name }}</bdi><StuckHint v-if="row.state === 'working'" :at="row.at" /></span>
            <span class="cl-line"><bdi>{{ row.line }}</bdi><template v-if="row.at">{{ ' · ' }}<span :title="new Date(row.at).toLocaleString()">{{ ago(row.at) }}</span></template></span>
        </button>
    </li>
</template>

<style scoped>
.cl-row { display: flex; flex-direction: column; gap: 2px; width: 100%; min-height: 44px; padding: 8px 10px; border: none; border-radius: 8px; background: none; color: var(--fg); font: inherit; text-align: left; cursor: pointer; }
.cl-row:hover { background: var(--hover); }
.cl-row.nested { padding-left: 28px; }
.cl-top { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 14px; font-weight: 500; }
.cl-name, .cl-line { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cl-line { display: block; padding-left: 16px; color: var(--muted); font-size: 12px; }
</style>

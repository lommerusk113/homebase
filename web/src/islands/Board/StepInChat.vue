<script setup lang="ts">
// A chat row's cells after the title, the same as a work row's: no stage bar or usage (a chat has none), no MR or
// branch, the chevron menu in the action column (its Open chat opens that chat in the pane), and how long ago it was active.
import { toRef } from 'vue';
import { ago } from '@/lib/time';
import { ChatRowsKey, useInjected } from '@/keys';
import ChatMenu from './ChatMenu.vue';

const props = defineProps<{ sid: string }>();
const { byId } = useInjected(ChatRowsKey);
const s = toRef(() => byId.value.get(props.sid)!);
</script>

<template>
    <td class="prog" />
    <td class="pr" />
    <td class="br" />
    <td class="act">
        <span class="slots">
            <span class="sl sl-b" />
            <span class="sl sl-i"><ChatMenu :sid="sid" /></span>
        </span>
    </td>
    <td class="when" :title="new Date(s.lastActivity ?? s.updated).toLocaleString()">{{ ago(s.lastActivity ?? s.updated) }}</td>
</template>

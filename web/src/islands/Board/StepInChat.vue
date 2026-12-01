<script setup lang="ts">
// A chat row's cells after the title, the same as a work row's: no stage bar or usage (a chat has none), no MR or
// branch, the chat icon in the action column (that chat in the pane, with its composer), and how long ago it was active.
import { toRef } from 'vue';
import { ago } from '@/lib/time';
import { ChatRowsKey, useInjected } from '@/keys';
import ChatIcon from '@/components/ChatIcon.vue';
import ChatMenu from './ChatMenu.vue';

const props = defineProps<{ sid: string }>();
const { byId, died, focus, openDied } = useInjected(ChatRowsKey);
// a died row's chat opened from here clears the row, as a click on the row does
const openChat = () => (died.value.some(d => d.id === props.sid) ? openDied(byId.value.get(props.sid)!) : focus(props.sid));
const s = toRef(() => byId.value.get(props.sid)!);
</script>

<template>
    <td class="prog" />
    <td class="pr" />
    <td class="br" />
    <td class="act">
        <span class="slots">
            <span class="sl sl-i" />
            <span class="sl sl-i"><ChatIcon @click="openChat()" /></span>
            <span class="sl sl-b" />
            <span class="sl sl-i"><ChatMenu :sid="sid" /></span>
        </span>
    </td>
    <td class="when" :title="new Date(s.lastActivity ?? s.updated).toLocaleString()">{{ ago(s.lastActivity ?? s.updated) }}</td>
</template>

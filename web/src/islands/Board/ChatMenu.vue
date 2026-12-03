<script setup lang="ts">
// A chat row's chevron menu: open the chat, stop its running turn (the chat stays), or Dismiss it (its Claude ends, a reopen resumes it; a stopped-mid-turn row with no Claude running is just put away).
import { toRef } from 'vue';
import { ChatRowsKey, useInjected } from '@/keys';
import { useHelperStop } from '@/composables/useHelperStop';
import { useChatClose } from '@/composables/useChatClose';
import RowMenu from '@/components/RowMenu.vue';

const props = defineProps<{ sid: string }>();
const { byId, died, focus, openDied, dismissDied } = useInjected(ChatRowsKey);
const isDied = toRef(() => died.value.some(d => d.id === props.sid));
// a died row's chat opened from here clears the row, as a click on the row does
const openChat = () => (isDied.value ? openDied(byId.value.get(props.sid)!) : focus(props.sid));
const { stopTurn, stopId } = useHelperStop();
const chat = useChatClose();
const s = toRef(() => byId.value.get(props.sid)!);
</script>

<template>
    <RowMenu>
        <button type="button" @click="openChat()">Open chat</button>
        <button v-if="s.status === 'working'" type="button" title="Interrupts what it does now; the chat stays open" @click="stopTurn(sid)">Stop this turn only</button>
        <button v-if="isDied && !chat.canClose(sid)" type="button" class="dismiss-btn" title="Its Claude is not running here: takes the row away on every device, as opening the chat does" @click="dismissDied(s)">Dismiss</button>
        <button v-if="chat.canClose(sid)" type="button" class="close-chat-btn" title="Ends this chat's Claude now · opening it or sending to it resumes the conversation" @click="chat.close(sid)">Dismiss chat</button>
        <button v-if="s.parentId" type="button" class="close-helper-btn" title="Closes the helper; its unmerged work stays and Re-open brings it back" @click="stopId(sid)">Dismiss helper</button>
    </RowMenu>
</template>

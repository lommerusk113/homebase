<script setup lang="ts">
// A chat row's ⋮: open the chat, or stop its running turn (the chat stays).
import { toRef } from 'vue';
import { ChatRowsKey, useInjected } from '@/keys';
import { useHelperStop } from '@/composables/useHelperStop';
import RowMenu from '@/components/RowMenu.vue';

const props = defineProps<{ sid: string }>();
const { byId, died, focus, openDied } = useInjected(ChatRowsKey);
// a died row's chat opened from here clears the row, as a click on the row does
const openChat = () => (died.value.some(d => d.id === props.sid) ? openDied(byId.value.get(props.sid)!) : focus(props.sid));
const { stopTurn, stopId } = useHelperStop();
const s = toRef(() => byId.value.get(props.sid)!);
</script>

<template>
    <RowMenu>
        <button type="button" @click="openChat()">Open chat</button>
        <button v-if="s.status === 'working'" type="button" title="Interrupts what it does now; the chat stays open" @click="stopTurn(sid)">Stop this turn only</button>
        <button v-if="s.parentId" type="button" class="close-helper-btn" title="Closes the helper; its unmerged work stays and Re-open brings it back" @click="stopId(sid)">Dismiss helper</button>
    </RowMenu>
</template>

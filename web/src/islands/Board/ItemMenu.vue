<script setup lang="ts">
// A work row's menu: its chat, details, Open on GitHub/GitLab (the MR/PR, or the GitLab issue of a row without one), Changes, stopping the helper's turn, Dismiss for a row with nothing left to act on, Dismiss helper or Dismiss chat (ends its Claude), and Move to.
import { ItemKey, SelectionKey, WorkItemsKey, useInjected } from '@/keys';
import { useStepIn } from '@/composables/useStepIn';
import { useHelperStop } from '@/composables/useHelperStop';
import { useChatClose } from '@/composables/useChatClose';
import RowMenu from '@/components/RowMenu.vue';
import DiffIcon from '@/components/DiffIcon.vue';
import { forgeWords } from '@/lib/forge';
import PinPicker from './PinPicker.vue';

const item = useInjected(ItemKey);
const { selected, toggle } = useInjected(SelectionKey);
const { canDismiss, dismiss } = useInjected(WorkItemsKey);
const { canStepIn, stepIn } = useStepIn();
const { stopTurn, canStop, attachHint, stop } = useHelperStop();
const chat = useChatClose();
</script>

<template>
    <RowMenu v-slot="{ open }">
        <button v-if="canStepIn(item)" type="button" @click="stepIn(item)">Open chat</button>
        <button type="button" @click="toggle(item)">{{ selected === item.key ? 'Hide details' : 'Show details' }}</button>
        <DiffIcon :item="item" />
        <a v-if="item.pr" :href="item.pr" target="_blank" rel="noopener" class="open-forge">Open on {{ forgeWords(item.pr).forge }}</a>
        <a v-else-if="item.issueUrl" :href="item.issueUrl" target="_blank" rel="noopener" class="open-forge">Open on GitLab</a>
        <button v-if="item.helperSession && item.agentStatus === 'running'" type="button" title="Interrupts what it does now; the helper stays open" @click="stopTurn(item.helperSession)">Stop this turn only</button>
        <button v-if="canDismiss(item)" type="button" class="dismiss-btn" title="Hides the row on every device until its helper works again" @click="dismiss(item)">Dismiss · handled elsewhere</button>
        <button v-if="canStop(item)" type="button" class="close-helper-btn stop-btn" :title="`${attachHint(item)} · its unmerged work stays and Re-open brings it back`" @click="stop(item)">Dismiss helper</button>
        <button v-if="!item.helperSession && chat.canClose(item.sessionId)" type="button" class="close-chat-btn stop-btn" title="Ends this row's chat (its Claude) now · opening it or sending to it resumes the conversation" @click="chat.close(item.sessionId)">Dismiss chat</button>
        <PinPicker v-if="open" />
    </RowMenu>
</template>

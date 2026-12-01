<script setup lang="ts">
// The project's main chat while it works: "<request>" with "project · Now: <step> · for 2m". Click chats with it. Leaves with the status.
import { toRef } from 'vue';
import { ChatRowsKey, useInjected } from '@/keys';
import StateDot from '@/components/StateDot.vue';
import ChatTag from '@/components/ChatTag.vue';
import StepInChat from './StepInChat.vue';
import StuckHint from './StuckHint.vue';

const props = defineProps<{ sid: string }>();
const { byId, focus, viewing, workingTitle, workingLine } = useInjected(ChatRowsKey);
const s = toRef(() => byId.value.get(props.sid)!);
</script>

<template>
    <tr class="starting working" :class="{ viewing: viewing(sid) }" :data-key="`working:${sid}`" role="button" @click="focus(sid)">
        <td class="what">
            <b><StateDot state="working" />{{ ' ' }}<ChatTag :kind="s.parentId ? 'helper' : 'main'" />{{ ' ' }}<bdi>{{ s.title || workingTitle(s) }}</bdi><template v-if="s.manual">{{ ' ' }}<span class="chip" title="Manual mode: you drive this chat, no helpers">manual</span></template><StuckHint :at="s.stepAt ?? s.lastActivity" /></b>
            <small class="next">{{ workingLine(s) }}</small>
        </td>
        <StepInChat :sid="sid" />
    </tr>
</template>

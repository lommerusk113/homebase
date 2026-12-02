<script setup lang="ts">
// The row's buttons in fixed slots (Changes, chat, one-click command, that it was sent, or Stop / Re-open on a helper in its own chat, then ⋮), so they line up on every row, filled or not.
import { ItemKey, useInjected } from '@/keys';
import DiffIcon from '@/components/DiffIcon.vue';
import SentPill from './SentPill.vue';
import ActionButton from './ActionButton.vue';
import StepInButton from './StepInButton.vue';
import StopButton from './StopButton.vue';
import ItemMenu from './ItemMenu.vue';
import { useHelperStop } from '@/composables/useHelperStop';

const item = useInjected(ItemKey);
const { canStop, canReopen, reopen } = useHelperStop();
</script>

<template>
    <td class="act">
        <span class="slots">
            <span class="sl sl-i"><DiffIcon :item="item" /></span>
            <span class="sl sl-i"><StepInButton /></span>
            <span class="sl sl-b">
                <SentPill v-if="item.sent || item.requested" />
                <ActionButton v-else-if="item.action && (item.sessionId || ['merge', 'rebase', 'unqueue', 'helper'].includes(item.action.kind ?? ''))" />
                <StopButton v-else-if="canStop(item)" />
                <wa-button v-else-if="canReopen(item)" class="reopen-btn" size="s" appearance="outlined" @click.stop="reopen(item)">Re-open</wa-button>
                <small v-else-if="item.note" class="muted">{{ item.note }}</small>
            </span>
            <span class="sl sl-i"><ItemMenu /></span>
        </span>
    </td>
</template>

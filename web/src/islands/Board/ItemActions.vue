<script setup lang="ts">
// The row's buttons in fixed slots (its Needs you marker, one-click command, that it was sent, or Re-open on a closed helper, then the chevron menu; Open chat, Changes and Dismiss helper live in the menu), so they line up on every row, filled or not.
import { ItemKey, useInjected } from '@/keys';
import SentPill from './SentPill.vue';
import ActionButton from './ActionButton.vue';
import NeedsYou from './NeedsYou.vue';
import ItemMenu from './ItemMenu.vue';
import { useStepIn } from '@/composables/useStepIn';
import { useHelperStop } from '@/composables/useHelperStop';

const item = useInjected(ItemKey);
const { canStepIn, asking } = useStepIn();
const { canReopen, reopen } = useHelperStop();
</script>

<template>
    <td class="act">
        <span class="slots">
            <span class="sl sl-i"><NeedsYou v-if="canStepIn(item) && asking(item)" /></span>
            <span class="sl sl-b">
                <SentPill v-if="item.sent || item.requested" />
                <ActionButton v-else-if="item.action && (item.sessionId || ['merge', 'rebase', 'unqueue', 'helper'].includes(item.action.kind ?? ''))" />
                <wa-button v-else-if="canReopen(item)" class="reopen-btn" size="s" appearance="outlined" @click.stop="reopen(item)">Re-open</wa-button>
                <small v-else-if="item.note" class="muted">{{ item.note }}</small>
            </span>
            <span class="sl sl-i"><ItemMenu /></span>
        </span>
    </td>
</template>

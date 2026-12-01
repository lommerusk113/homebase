<script setup lang="ts">
// The row's first cell: its title (with, in the narrow board, its stage word and age) over its next step (Dismiss and Move to are in the row's ⋮). The CI pill here shows only where the board is too narrow for the MR column (styles.css).
import { COL } from 'old/core.js';
import { ago } from '@/lib/time';
import { ItemKey, useInjected } from '@/keys';
import CiPill from '@/components/CiPill.vue';
import ItemTitle from './ItemTitle.vue';
import NextLine from './NextLine.vue';

const item = useInjected(ItemKey);
</script>

<template>
    <td class="what">
        <CiPill :pipeline="item.prState?.pipeline" narrow />
        <span class="what-top"><ItemTitle /><small class="stage-word" :style="{ '--c': `var(${COL[item.column].color})` }">{{ item.stageLabel }}<span v-if="item.updated" class="muted">{{ ` · ${ago(item.updated)}` }}</span></small></span>
        <NextLine />
    </td>
</template>

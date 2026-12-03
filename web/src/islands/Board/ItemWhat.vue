<script setup lang="ts">
// The row's first cell: its title (with, in the narrow board, its stage word and age) over its next step (Dismiss and Move to are in the row's chevron menu).
import { COL } from 'old/core.js';
import { ago } from '@/lib/time';
import { stateWord } from '@/lib/rows';
import { ItemKey, useInjected } from '@/keys';
import ItemTitle from './ItemTitle.vue';
import NextLine from './NextLine.vue';

const item = useInjected(ItemKey);
</script>

<template>
    <td class="what">
        <span class="what-top"><ItemTitle /><small class="stage-word" :style="{ '--c': `var(${COL[item.column].color})` }">{{ stateWord(item) }}<span v-if="item.updated" class="muted">{{ ` · ${ago(item.updated)}` }}</span></small></span>
        <NextLine />
    </td>
</template>

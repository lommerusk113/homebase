<script setup lang="ts">
// Moves the row to another section by hand: a small select in the row's chevron menu, with "pinned" beside it while it holds.
// Auto drops the pin; the pin also drops itself when the row's computed state changes (server/pins.mjs).
import { DONE_COLUMNS, SECTIONS } from '@/lib/rows';
import { ItemKey, WorkItemsKey, useInjected } from '@/keys';

const item = useInjected(ItemKey);
const { pin } = useInjected(WorkItemsKey);
// each section's first column is where a pin puts a row
const where = (c: Column | undefined) => (c && DONE_COLUMNS.includes(c) ? 'Done' : SECTIONS.find(s => (s.columns as readonly Column[]).includes(c!))?.label ?? c);

function pick(e: Event) {

    const select = e.target as HTMLSelectElement;
    pin(item.value, select.value as Column | 'auto');
    select.value = item.value.pinned ? item.value.column : 'auto'; // the next poll has the server's word
}
</script>

<template>
    <span class="pin" @click.stop>
        <select class="pin-sel" aria-label="Move to another section" title="Move this row to another section" :value="item.pinned ? item.column : 'auto'" @change="pick">
            <option value="auto">{{ item.pinned ? `Auto (${where(item.autoColumn)})` : 'Move to…' }}</option>
            <option v-for="s in SECTIONS" :key="s.key" :value="s.columns[0]">{{ s.label }}</option>
        </select>
        <span v-if="item.pinned" class="chip pin-mark" title="Held here until the row changes">pinned</span>
    </span>
</template>

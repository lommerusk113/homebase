<script setup lang="ts">
// One of the board's sections: its work rows, then the review requests and the chats' own rows it holds (Needs you:
// asking and stopped chats; Claude is working: starting and working ones). Only drawn when it has rows (useBoardGroups).
import { computed } from 'vue';
import { LEGEND, SECTIONS, type Section } from '@/lib/rows';
import { BoardGroupsKey, ChatRowsKey, useInjected } from '@/keys';
import StateDot from '@/components/StateDot.vue';
import ItemRows from './ItemRows.vue';
import ReviewRow from './ReviewRow.vue';
import StartingRow from './StartingRow.vue';
import WorkingRow from './WorkingRow.vue';
import AskingRow from './AskingRow.vue';
import LegendHelp from './LegendHelp.vue';
import DiedRow from './DiedRow.vue';

const props = defineProps<{ section: Section; first?: boolean }>();
const { items, reviewsIn, count } = useInjected(BoardGroupsKey);
const { starting, working, asking, died } = useInjected(ChatRowsKey);
const def = computed(() => SECTIONS.find(s => s.key === props.section)!);
</script>

<template>
    <section :id="section === 'needs-you' ? 'needs-you' : undefined" :class="`group g-${section}`">
        <h2 class="g-head" :title="LEGEND"><StateDot :state="def.dot" :tip="LEGEND" />{{ def.label }} · {{ count(section) }}<LegendHelp v-if="first" /></h2>
        <table class="rows" role="grid" :aria-label="def.label">
            <!-- widths come from here, not from the first row: a review row there spans columns and leaves the hidden ones to share the room -->
            <colgroup><col class="what" /><col class="prog" /><col class="pr" /><col class="br" /><col class="act" /><col class="when" /></colgroup>
            <ItemRows v-for="x in items(section)" :id="x.key" :key="x.key" />
            <!-- after the item rows: a fixed-layout table takes its column widths from the first row, and these span them all -->
            <ReviewRow v-for="r in reviewsIn(section)" :key="r.url" :url="r.url" />
            <template v-if="section === 'doing'">
                <StartingRow v-for="p in starting" :key="p.key" :sid="p.sid" :issue="p.n" />
                <WorkingRow v-for="s in working" :key="`working:${s.id}`" :sid="s.id" />
            </template>
            <template v-else-if="section === 'needs-you'">
                <AskingRow v-for="s in asking" :key="`asking:${s.id}`" :sid="s.id" />
                <DiedRow v-for="s in died" :key="`died:${s.id}`" :sid="s.id" />
            </template>
        </table>
    </section>
</template>


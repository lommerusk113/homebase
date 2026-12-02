<script setup lang="ts">
// The pill itself: the chosen milestone, its open count, due date and progress; a spinner while anything loads.
import { computed } from 'vue';
import { pillLabel } from '@/lib/milestone';
import { MilestoneFilterKey, useInjected } from '@/keys';

const { data, busy, ms, listLoading, empty } = useInjected(MilestoneFilterKey);

const label = computed(() => (ms.value ? pillLabel(ms.value) : null));
const title = computed(() => (listLoading.value ? 'Loading milestones…' : empty.value?.tip ?? label.value?.tip ?? 'Show only work items of a milestone'));
// the due date: "due Fri" within the week, else "due 1 Dec"; amber once it has passed
const dueAt = computed(() => (ms.value?.due && !ms.value.mine ? new Date(`${ms.value.due}T23:59:59`) : null));
const dueText = computed(() => {
    const d = dueAt.value;
    const days = d ? (d.getTime() - Date.now()) / 86400_000 : 0;

    return d ? `due ${d.toLocaleDateString(undefined, days >= 0 && days < 7 ? { weekday: 'short' } : { day: 'numeric', month: 'short' })}` : '';
});
// "5 of 12 issues done" once the total is known; your own issues have no total, so they keep "n open"
const count = computed(() => (ms.value && !ms.value.mine && ms.value.total != null ? `${ms.value.closed} of ${ms.value.total} issues done` : label.value?.text));
const done = computed(() => (ms.value?.total ? Math.round(100 * ms.value.closed / ms.value.total) : 0));
</script>

<template>
    <summary :title>
        <template v-if="listLoading"><span>⚑</span><span class="ld">Loading…</span><wa-spinner /></template>
        <template v-else-if="empty"><span>⚑</span><span>{{ empty.text }}</span></template>
        <template v-else>
            <span>{{ ms?.mine ? '@' : '⚑' }}</span><span class="t">{{ ms ? ms.title : 'No milestone' }}</span>
            <template v-if="ms">
                <span class="n">· {{ count }}</span>
                <span v-if="dueAt" class="d" :class="{ late: dueAt.getTime() < Date.now() }">· {{ dueText }}</span>
                <!-- the progress bar once the issue groups are in -->
                <span v-if="ms.groups" class="ms-bar"><b :style="{ width: `${done}%` }" /></span>
            </template>
            <wa-spinner v-if="ms?.loading || data?.updating" />
        </template>
        <!-- the milestone being switched to: the old data stays, dimmed, until the new one's is in -->
        <wa-spinner v-if="busy != null" class="picked" />
    </summary>
</template>

<style scoped>
/* phone: the milestone shows its name only; the count, bar and due date are in its menu (styles.css hides .n and .ms-bar) */
@media (max-width: 900px) { .d { display: none; } }
</style>

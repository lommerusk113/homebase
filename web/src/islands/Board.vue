<script setup lang="ts">
// The board: work items, review requests and the chats' own rows in three sections by who acts next, and Done behind a button. Mounted once into
// #masters by renderBoard() (public/list.js); every redraw of the old page is a bump it follows.
import { onBeforeUpdate, onMounted, onUpdated, provide, watchEffect } from 'vue';
import { hooks, setWorkCount } from 'old/core.js';
import { BoardGroupsKey, ChatRowsKey, CommentsKey, ForgeNotesKey, ProjectKey, ReviewsKey, SelectionKey, SentMarksKey, UnfoldKey, WorkItemsKey } from '@/keys';
import { useProject } from '@/composables/useProject';
import { useSentMarks } from '@/composables/useSentMarks';
import { useWorkItems } from '@/composables/useWorkItems';
import { useSelection } from '@/composables/useSelection';
import { useComments } from '@/composables/useComments';
import { useChatRows } from '@/composables/useChatRows';
import { useReviews } from '@/composables/useReviews';
import { useForgeNotes } from '@/composables/useForgeNotes';
import { useUnfold } from '@/composables/useUnfold';
import { useBoardGroups } from '@/composables/useBoardGroups';
import Welcome from './Board/Welcome.vue';
import ForgeNotes from './Board/ForgeNotes.vue';
import BoardSection from './Board/BoardSection.vue';
import DoneRows from './Board/DoneRows.vue';
import BoardLegend from './Board/BoardLegend.vue';

const marks = useSentMarks(), work = useWorkItems(marks), chats = useChatRows(work), reviews = useReviews();
const { hasProjects, sections, loading, empty, needsCount } = provideAll();

function provideAll() {

    const board = useBoardGroups(work, chats, reviews);
    provide(ProjectKey, useProject());
    provide(SentMarksKey, marks);
    provide(WorkItemsKey, work);
    provide(SelectionKey, useSelection());
    provide(CommentsKey, useComments());
    provide(ChatRowsKey, chats);
    provide(ReviewsKey, reviews);
    provide(ForgeNotesKey, useForgeNotes());
    provide(UnfoldKey, useUnfold());
    provide(BoardGroupsKey, board);

    return board;
}

// the Work count in the board's title and on the phone's Work button
watchEffect(() => setWorkCount(needsCount.value));

// keys.js keeps the rows focusable (roving tabindex, ARIA state) after each draw, and puts focus back on the row it
// tracks when the draw took that row's element away
const pane = () => document.getElementById('masters');
let hadFocus = false;
const drawn = () => hooks.rendered?.(hadFocus && !pane()?.contains(document.activeElement));
onBeforeUpdate(() => { hadFocus = !!pane()?.contains(document.activeElement); });
onMounted(drawn);
onUpdated(drawn);
</script>

<template>
    <Welcome v-if="!hasProjects" />
    <template v-else>
        <ForgeNotes />
        <div v-if="empty" class="welcome">{{ empty }}</div>
        <template v-else>
            <BoardLegend />
            <div v-if="loading" class="d-empty">Loading the milestone…</div>
            <BoardSection v-for="s in sections" :key="s.key" :section="s.key" />
            <DoneRows />
        </template>
    </template>
</template>

<style>
/* The board keeps styles.css's look, which counts on the browser's own margins and paddings (a report's paragraphs
   and lists, the detail's headings): the islands' reset is taken back here. */
@layer base {
    #masters.hb-island :where(*, ::before, ::after) {
        border: revert-layer;
        margin: revert-layer;
        padding: revert-layer;
    }
    #masters.hb-island :where(button) {
        font: revert-layer;
        color: revert-layer;
        background: revert-layer;
        cursor: revert-layer;
    }
}
/* the gutter once held Dismiss, now in the row's ⋮: the state dot leads the title instead */
#masters .rows .what { padding-left: 12px; }
/* the board column (design: one line per row): the title, then its stage word in the column's colour and its age;
   the stage bar (styles.css) and the age column give way to it */
#masters .rows .what-top { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 10px; min-width: 0; } /* the stage word drops under a title that would shrink to nothing */
#masters .rows .what-top > b { flex: 0 1 auto; min-width: 0; max-width: 100%; }
#masters .rows .stage-word { display: none; flex: none; font-size: 12px; font-weight: 600; color: var(--c); }
@container (max-width: 900px) {
    #masters .rows .stage-word { display: inline; }
    #masters .rows .when { width: 0; max-width: 0; padding: 0; }
    #masters .rows .act { padding-right: 8px; } /* buttons clear the card's edge once the age column is gone */
}
/* while Stop asks "Stop helper?", it takes the icons' room */
#masters .rows .sl-b:has(.cs-q) { width: auto; }
/* the quiet Open chat link is wider than an icon */
#masters .rows .sl-i:has(.step-in) { width: auto; }
#masters .rows .slots:has(.cs-q) .sl-i { display: none; }
</style>

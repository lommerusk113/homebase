import { computed, toRef } from 'vue';
import { hooks, inView } from 'old/core.js';
import { forgeWords } from '@/lib/forge';
import { DONE_COLUMNS, SECTIONS, type Section } from '@/lib/rows';
import { oldState } from '@/old';
import type { useWorkItems } from '@/composables/useWorkItems';
import type { useChatRows } from '@/composables/useChatRows';
import type { useReviews } from '@/composables/useReviews';

/** The board's sections: Needs you, Claude is working and Waiting on others, each only when it has rows, and Done behind a button. */
export function useBoardGroups(work: ReturnType<typeof useWorkItems>,
                               chats: ReturnType<typeof useChatRows>,
                               reviews: ReturnType<typeof useReviews>) {

    const hasProjects = toRef(() => oldState.value.tracked.length > 0);
    const columnsOf = (key: Section): readonly Column[] => SECTIONS.find(s => s.key === key)!.columns;
    /** the section's work items, newest work first (items come sorted) */
    const items = (key: Section) => work.items.value.filter(x => columnsOf(key).includes(x.column));
    const done = computed(() => work.items.value.filter(x => DONE_COLUMNS.includes(x.column)));
    // a review request waits on you until its findings went out, then on its author
    const reviewsIn = (key: Section) => (key === 'doing' ? [] : reviews.reviews.value.filter(r => (reviews.findings(r)?.kind === 'sent') === (key === 'waiting')));
    // the chats' own rows and review requests a section also holds
    const extra = (key: Section) => (key === 'doing' ? chats.starting.value.length + chats.working.value.length
        : key === 'needs-you' ? chats.asking.value.length + chats.died.value.length + reviewsIn(key).length
            : reviewsIn(key).length);
    const count = (key: Section) => items(key).length + extra(key);

    const sections = computed(() => SECTIONS.filter(s => count(s.key)));
    // reads oldState so a bump (renderBoard, after the hold ends) recomputes it; the hook alone is no reactive source
    const loading = computed(() => oldState.value && !!hooks.milestoneHolding?.());
    // a board with no rows at all says so in words, as the welcome does
    const empty = computed(() => {
        if (SECTIONS.some(s => count(s.key)) || done.value.length) {
            return null;
        }
        const forges = oldState.value.sessions.filter(inView).flatMap(s => (s.forge ? [s.forge] : []));
        const bad = forges.find(f => f.problem), { mr } = forgeWords((bad ?? forges[0])?.name);

        // not "none": a forge we couldn't ask has not said there are none
        return loading.value ? 'Loading the milestone…' : bad ? `Couldn't load ${mr}s from ${bad.name}` : `No ${mr}s or subagents right now`;
    });
    const needsCount = computed(() => count('needs-you'));

    return { hasProjects, sections, items, done, reviewsIn, count, loading, empty, needsCount };
}

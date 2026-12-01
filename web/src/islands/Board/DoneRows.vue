<script setup lang="ts">
// Done: finished helpers, merged and closed MRs, out of the board's way behind a "Done n" button that opens them in a slide-in.
import { BoardGroupsKey, useInjected } from '@/keys';
import { usePanel } from '@/composables/usePanel';
import SlideIn from '@/components/SlideIn.vue';
import ItemRows from './ItemRows.vue';

const { done } = useInjected(BoardGroupsKey);
const { open } = usePanel();
</script>

<template>
    <button v-if="done.length" type="button" class="done-btn" @click="open('done')">Done {{ done.length }} · finished, merged, closed ›</button>
    <SlideIn name="done" title="Done">
        <section class="group g-done">
            <table class="rows" role="grid" aria-label="Done">
                <ItemRows v-for="x in done" :id="x.key" :key="x.key" />
            </table>
        </section>
    </SlideIn>
</template>

<style scoped>
.done-btn { padding: 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--th-raised); color: var(--muted); font: inherit; font-size: 12px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; text-align: left; cursor: pointer; }
.done-btn:hover { color: var(--fg); background: var(--hover); }
</style>

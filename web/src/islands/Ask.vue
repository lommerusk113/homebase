<script setup lang="ts">
// Between the feed and the dock: the question Claude asks on its pane, a starting chat's startup question, and the info line.
import { provide } from 'vue';
import 'old/vendor/webawesome/components/button/button.js'; // defined before the first render, see Composer.vue
import { AskKey, BootKey, NoticeKey, SendKey } from '@/keys';
import { useAsk } from '@/composables/useAsk';
import { useBoot } from '@/composables/useBoot';
import { useNotice } from '@/composables/useNotice';
import { useSend } from '@/composables/useSend';
import AskCard from './Ask/AskCard.vue';
import BootCard from './Ask/BootCard.vue';
import InfoLine from './Ask/InfoLine.vue';

provide(AskKey, useAsk());
provide(BootKey, useBoot());
provide(NoticeKey, useNotice());
provide(SendKey, useSend());
</script>

<template>
    <AskCard />
    <BootCard />
    <InfoLine />
</template>

<style>
/* the card above the composer (design: live question card): amber 1.5px edge on a raised card, 18px question, rows with a number and "Recommended", the other ways out as amber links */
#ask.c-ask, #wait.c-wait { box-sizing: border-box; width: min(100% - 32px, 760px); margin: 0 auto 6px; padding: 16px; gap: 12px; max-height: 45vh; overflow: auto; border: 1.5px solid var(--c-needs); border-radius: 14px; background: var(--th-raised); animation: none; }
#ask.c-ask::before, #wait.c-wait::before { display: none; }
#ask.c-ask.risky { border-color: var(--c-danger); }
#ask .c-ask-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 13px; }
#ask .c-ask-topic { padding: 1px 9px; border: 1px solid var(--line); border-radius: 999px; font-size: 12px; color: var(--muted); }
#ask .c-ask-work { font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#ask .c-ask-q { margin: 0; font-size: 18px; font-weight: 700; line-height: 1.4; }
#ask .c-ask-why { margin: -6px 0 0; font-size: 13px; line-height: 1.4; color: var(--muted); }
#ask .c-ask-why :is(b, strong) { color: var(--th-ink); }
#ask .c-ask-detail { max-height: 8lh; margin: 0; padding: 10px 12px; border: 0; border-radius: 8px; background: var(--th-bg); }
#ask .c-term { display: flex; flex-wrap: wrap; align-items: center; gap: 0 4px; font-size: 12px; color: var(--muted); }
#ask .c-term wa-button::part(base) { color: var(--c-needs); font-weight: 600; font-size: 13px; text-decoration: underline; text-underline-offset: 3px; background: none; border: 0; }
#ask #ask-term { display: block; }
#ask #ask-term[hidden] { display: none; }
:is(#ask, #wait) .c-opts { gap: 6px; }
:is(#ask, #wait) wa-button.c-opt::part(base), :is(#ask, #wait) .c-opt.ro { min-height: 40px; padding: 8px 12px 8px 8px; border: 0; border-radius: 8px; background: color-mix(in srgb, var(--th-ink) 9%, transparent); color: var(--th-ink); font-size: 14px; line-height: 1.3; }
:is(#ask, #wait) wa-button.c-opt:hover:not([disabled])::part(base) { background: color-mix(in srgb, var(--th-ink) 15%, transparent); }
:is(#ask, #wait) .c-opt .k { width: 22px; height: 22px; border-radius: 6px; background: var(--th-surface); color: var(--th-ink); font-size: 12px; }
:is(#ask, #wait) .c-opt.primary .k { background: var(--th-surface); color: var(--th-ink); }
:is(#ask, #wait) .c-opt .rec { padding: 0 8px; background: color-mix(in srgb, var(--c-needs) 18%, transparent); color: var(--c-needs); }
:is(#ask, #wait) wa-button.c-opt.quiet::part(base) { min-height: 0; padding: 2px 6px; background: none; color: var(--muted); }
#wait .c-wait-q { font-size: 18px; font-weight: 500; line-height: 1.4; }
#wait .c-wait-ctx { font-size: 14px; }
</style>

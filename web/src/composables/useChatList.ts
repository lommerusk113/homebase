// The Chats slide-in's rows: every chat of the board's project, the main chat first, then its helpers and subagents,
// then the other chats; each with its state dot, kind, line and how to open it.
import { computed } from 'vue';
import { visibleSessions } from 'old/core.js';
import { selectChat, mainSession, toMain } from 'old/chat.js';
import { oldState } from '@/old';
import { sessionTopic } from '@/lib/board';
import { reasonOf, type DotState } from '@/lib/rows';
import { usePanel } from '@/composables/usePanel';
import type { ChatKind } from '@/components/ChatTag.vue';

export interface ChatListRow {
    id: string;
    name: string;
    kind: ChatKind;
    state: DotState;
    /** "Working · <step>" and the like */
    line: string;
    /** its newest output, for the age and "stuck?" */
    at: number | null;
    depth: 0 | 1;
    open: () => void;
}

const WORD: Partial<Record<DotState, string>> = { asks: 'Needs you', died: 'Stopped mid-turn', working: 'Working', idle: 'Idle', readonly: 'Read only' };

export function useChatList() {

    const { close } = usePanel();
    const go = (f: () => void) => () => {
        f();
        close();
    };

    function row(s: Session, kind: ChatKind, depth: 0 | 1, main: Session | null): ChatListRow {

        const state: DotState = reasonOf(s) ?? (s.status === 'working' ? 'working' : 'idle');
        const what = state === 'working' ? s.step || sessionTopic(s) : state === 'asks' ? s.question || s.needsText || sessionTopic(s) : sessionTopic(s);

        return {
            id: s.id, name: s.title || sessionTopic(s), kind, state, depth, line: `${WORD[state]} · ${what}`, at: s.stepAt ?? s.lastActivity ?? s.updated,
            open: go(() => (s.id === main?.id ? toMain() : selectChat(s.id, { by: 'click', focus: true }))),
        };
    }

    // a chat's subagents with a transcript of their own: read only, opened in its chat
    const subagents = (s: Session): ChatListRow[] => (s.agents ?? []).filter(a => a.status === 'running').map(a => ({
        id: `${s.id}:${a.id}`, name: a.description, kind: 'subagent', state: 'readonly', depth: 1, line: 'Read only · looks things up for its chat', at: null,
        open: go(() => selectChat(s.id, { by: 'click', helper: { id: a.id, description: a.description } })),
    }));

    const rows = computed((): ChatListRow[] => {
        void oldState.value;
        const all = visibleSessions(), main = mainSession() ?? null;
        const helpersOf = (p: Session) => all.filter(o => o.parentId === p.id).flatMap(h => [row(h, 'helper', 1, main), ...subagents(h)]);
        const top = all.filter(s => !s.parentId || !all.some(p => p.id === s.parentId))
            .toSorted((a, b) => Number(b.id === main?.id) - Number(a.id === main?.id) || (b.created ?? 0) - (a.created ?? 0));

        return top.flatMap(s => [row(s, s.id === main?.id ? 'main' : 'chat', 0, main), ...subagents(s), ...helpersOf(s)]);
    });

    return { rows, backToMain: go(toMain) };
}

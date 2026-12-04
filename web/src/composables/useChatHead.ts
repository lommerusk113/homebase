// The chat head: the shown chat's tabs, branch and Push, the way back from a focused chat or helper, "Next" after an
// answer, and the newer-session note. public/chat.js fills `head` in showHead and bumps; the actions stay there.
import { reactive, toRef } from 'vue';
import { api, state, vue } from 'old/core.js';
import { activeHelper, selectChat, head, mainSession, toMain, unfocusChat } from 'old/chat.js';
import { oldState } from '@/old';
import { sessionTopic } from '@/lib/board';
import { openHelpers, reasonOf } from '@/lib/rows';
import type { ChatKind } from '@/components/ChatTag.vue';
import type { DotState } from '@/components/StateDot.vue';

export interface ChatTab {
    id: string;
    name: string;
    kind: ChatKind;
    state: DotState;
    current: boolean;
}

const name = (s: Session) => s.title || sessionTopic(s);
const dot = (s: Session): DotState => reasonOf(s) ?? (s.status === 'working' ? 'working' : 'idle');

// What the shown chat's last push said; reset when the chat changes.
const push = reactive({ sid: '', busy: false, err: '' });

/** The chat head's state and actions; reads oldState, so it follows every bump. */
export function useChatHead() {

    const view = () => {
        void oldState.value;
        const s = head.session, main = mainSession(), helper = activeHelper();
        const off = !!s && s.id === state.focus;
        const parent = (s?.parentId && state.sessions.find(o => o.id === s.parentId)) || null;

        return { s, main, helper, off, parent };
    };

    // Main chat first, then its project's open feature chats, then the focused chat or helper: the Chats panel has the rest.
    const tabs = toRef((): ChatTab[] => {
        const { s, main, helper, off } = view();
        const list: ChatTab[] = [];
        if (main) {
            list.push({ id: main.id, name: name(main), kind: 'main', state: dot(main), current: !off });
            // open: its tmux runs (home), so an idle-closed one drops out
            for (const f of state.sessions.filter(o => o.feature && o.home && !o.parentId && o.project === main.project && o.id !== main.id)) {
                list.push({ id: f.id, name: name(f), kind: 'feature', state: dot(f), current: off && !helper && s?.id === f.id });
            }
        }
        if (list.some(t => t.current && t.kind === 'feature')) {
            // the focused chat is a pinned feature tab already
        } else if (helper && s) {
            list.push({ id: `${s.id}:${helper.id}`, name: helper.description, kind: 'helper', state: dot(s), current: true });
        } else if (off && s) {
            list.push({ id: s.id, name: name(s), kind: s.parentId ? 'helper' : 'chat', state: dot(s), current: true });
        }

        return list;
    });

    // What the page is showing, for screen readers and the tests: "Main chat · …", "Helper · …" or the focused chat's title.
    const title = toRef(() => {
        const { s, helper, off } = view();
        if (helper) {
            return `Helper · ${helper.description}`;
        }
        if (off && s) {
            return `${s.parentId ? 'Helper · ' : ''}${name(s)}`;
        }

        return s ? `Main chat · ${name(s)}` : 'Main chat';
    });

    // A focused chat's or helper's way back: to the chat that started it, else the main chat.
    const back = toRef(() => {
        const { s, helper, off, parent } = view();
        if (!off || !s) {
            return null;
        }

        return helper ? `← Back to ${name(s)}` : parent ? `← Back to ${name(parent)}` : '← Back to main';
    });

    const next = toRef(() => (view().off ? head.next : null));
    const newer = toRef(() => (void oldState.value, head.newer));
    const helpers = toRef(() => {
        const { main } = view();

        return main ? openHelpers(state.sessions, main.id) : 0;
    });

    // running subagents of the main chat and its helpers
    const subagents = toRef(() => {
        const { main } = view();

        return main ? state.sessions.filter(o => o.id === main.id || o.parentId === main.id).reduce((n, o) => n + (o.subagents?.running ?? 0), 0) : 0;
    });

    const session = toRef(() => view().s);
    const branch = toRef(() => view().s?.branch ?? '');
    // a work repo's default branch: worth a second look before committing there
    const branchWarn = toRef(() => /^(main|master)$/.test(branch.value) && !view().s?.hobby);
    const unpushed = toRef(() => view().s?.unpushed ?? 0);
    const canPush = toRef(() => unpushed.value > 0 && !view().s?.pushBlocked);
    const pushErr = toRef(() => (push.sid === view().s?.id ? push.err : ''));

    // The server decides what may go (never a work repo's default branch, never a force); its last git error shows next to the button.
    async function pushNow() {

        const s = view().s;
        if (!s || push.busy) {
            return;
        }

        Object.assign(push, { sid: s.id, busy: true, err: '' });
        try {
            const r = await api('/api/push', { method: 'POST', body: JSON.stringify({ session: s.id }) });
            if (!r.ok) {
                throw new Error((await r.text()) || `Push failed (${r.status})`);
            }
            s.unpushed = (await r.json()).unpushed;
        } catch (e) {
            push.err = e instanceof Error ? e.message : 'Push failed';
        }
        push.busy = false;
        vue.bump();
    }

    const pick = (t: ChatTab) => (t.current ? undefined : t.kind === 'main' ? toMain() : selectChat(t.id, { by: 'click', focus: true }));

    return {
        tabs, title, back, next, newer, helpers, subagents, session, branch, branchWarn, unpushed, canPush, pushErr,
        pushing: toRef(push, 'busy'),
        pushNow,
        pick,
        goBack: unfocusChat,
        goNext: () => head.next && selectChat(head.next.id, { by: 'click', focus: true }),
        switchNewer: () => head.newer && selectChat(head.newer.id, { by: 'click' }),
    };
}

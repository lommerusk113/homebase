import { computed, reactive } from 'vue';
import { inView, markHandled, state } from 'old/core.js';
import { ago } from '@/lib/time';
import { askedIds, waitsOnYou } from '@/lib/waiting';
import { isMaster, selectChat } from 'old/chat.js';
import { issueChat, startingIssues, sessionTopic, workingTitle, workingLine } from '@/lib/board';
import { oldState } from '@/old';
import { useNotice } from '@/composables/useNotice';
import type { useWorkItems } from '@/composables/useWorkItems';

const handled = reactive(new Set<string>()); // replies marked as handled here, until the next poll has the server's word

// A main chat whose turn never ended and went silent for 30 minutes (the laptop slept, Claude hangs): without a row it
// would only vanish from Doing. It stays under Needs you until the user opens it, per turn: opening marks the turn's last
// entry (diedId) handled on the server, so every device drops it; `seen` hides it here until the next poll says so.
const seen = reactive(new Set<string>());

/** The board's rows for the chats themselves: waiting on you, stopped mid-turn, working, or starting on an issue. */
export function useChatRows(work: ReturnType<typeof useWorkItems>) {

    // newest chat first, by when it started, so a chat's row never moves inside its group as chats take turns writing
    const visible = computed(() => oldState.value.sessions.filter(inView).toSorted((a, b) => (b.created ?? 0) - (a.created ?? 0) || a.id.localeCompare(b.id)));
    const byId = computed(() => new Map(visible.value.map(s => [s.id, s])));
    // the main chats and the chats Homebase started on an issue (in its worktree, so never the project's main chat)
    const ownRow = (s: Session) => isMaster(s) || !!issueChat(s);

    // these rows are main chats only, never hidden by the milestone filter: a main chat works on many issues, so where it is
    // checked out or cd'd says nothing about its milestone

    // a chat whose question names an MR shown in Needs you is that row (askedBy), else it gets its own row
    const asked = computed(() => askedIds(work.items.value));
    const asking = computed(() => visible.value.filter(s => waitsOnYou(s) && !asked.value.has(s.id) && !(s.needsId && !s.asking && handled.has(s.needsId))));
    const died = computed(() => visible.value.filter(s => !!s.died && ownRow(s) && s.status !== 'working' && !waitsOnYou(s) && !seen.has(s.diedId ?? s.id)));
    // "#N · starting…": the main chat took the issue on, but no subagent or MR shows it yet
    const starting = computed(() => visible.value.filter(ownRow).flatMap(s => {
        const items = visible.value.filter(o => o.project === s.project).flatMap(o => o.items || []);

        return startingIssues(s, items).map(n => ({ key: `starting:${s.id}:${n}`, sid: s.id, n }));
    }));
    // one row per session: a "starting #N" placeholder already stands for a working chat
    const working = computed(() => visible.value.filter(s => ownRow(s) && s.status === 'working' && !waitsOnYou(s) && !starting.value.some(p => p.sid === s.id)));

    /** A reply that wrongly needs you can be marked as handled; a question or permission prompt is answered in the chat (null). */
    const replyOf = (s: Session) => (s.asking ? null : s.needsId ?? null);
    const markDone = (s: Session) => {
        const reply = replyOf(s);
        if (reply) {
            markHandled(s.id, reply).then(() => handled.add(reply), err => useNotice().showError(err.message || 'Couldn’t mark this as handled')); // the next poll has the server's word either way
        }
    };
    /** Dismiss on a died row: handled on every device, as opening it is, without opening the chat */
    const dismissDied = (s: Session) => {
        seen.add(s.diedId ?? s.id);
        if (s.diedId) {
            markHandled(s.id, s.diedId).catch(() => seen.delete(s.diedId!)); // not saved: the row comes back to open again
        }
    };
    const openDied = (s: Session) => {
        dismissDied(s);
        selectChat(s.id, { by: 'click', focus: true });
    };

    /** the chat open in the pane (not the main chat): its row is marked */
    const viewing = (sid: string) => (oldState.value, state.focus === sid);
    const title = (s: Session) => s.title || sessionTopic(s);
    // "now" or "3m ago": how long the chat has been quiet
    const quietFor = (s: Session) => ago(s.lastActivity ?? s.updated);

    return {
        byId, asking, died, starting, working, replyOf, markDone, openDied, dismissDied, viewing, title, quietFor, workingTitle, workingLine,
        focus: (id: string) => selectChat(id, { by: 'click', focus: true })
    };
}

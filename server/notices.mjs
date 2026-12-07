// Helper notices: when a helper's turn ends (finished, or it waits on you), the server types one note into its parent chat,
// `Helper "<title>" finished: <TLDR>` or `Helper "<title>" needs you`, through autosend.mjs, so it is logged as Homebase's own
// note. One per hand-back (the reply to a message typed into it; a turn a background task's notification began restates it): helper id -> the key of the last one told, in notices.json in the Homebase dir, so a reload never repeats
// it. A parent that isn't running (closed as idle, its tmux gone) is not started for it: the note waits until a write starts it.
// A helper closed on request tells nobody. A reply that leaves a decision to the user ("Tell me whether…") is a needs you, never
// a finished report (only for a chat without the MCP: set_waiting and the reply lint own it otherwise), even when the helper forgot to ask it (replylint.mjs blocks that once). Run on the reaper tick (server.mjs).
import { readFileSync } from 'node:fs';
import { writeFile, rename, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { helpers } from './tmux.mjs';
import { helperView, chatIn, parentTmux, closedAsk } from './helpers.mjs';
import { processOf, EXITED, STOPPED } from './liveness.mjs';
import { autoSend } from './autosend.mjs';
import { asksDecision } from './asks.mjs';
import { isMcp } from './reports.mjs';

const noticed = new Map();
const busy = new Set();
let savedIn = null, seeded = true, saving = Promise.resolve();

export function loadNotices(dir) {

    savedIn = dir;
    noticed.clear();
    try {
        for (const [id, key] of Object.entries(JSON.parse(readFileSync(join(dir, 'notices.json'), 'utf8')))) {
            noticed.set(id, key);
        }
        seeded = true;
    } catch {
        seeded = false; // first run (or a broken file): what is already finished counts as told, so an upgrade sends no backlog
    }
}

const oneLine = text => text.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim().slice(0, 300);

/** What the parent should hear about helper h in view v (helperView): { key, text } or null. Pure. */
export function noticeOf(h, v) {

    const read = `(homebase helper read ${h.id.slice(0, 8)})`;
    const needs = key => ({ key, text: `Helper "${h.title}" needs you ${read}` });
    // one hand-back per message typed into it: a turn a finished background task began (a task notification) only restates it
    const turn = v.typedAt && v.typedAt <= (v.replyAt ?? 0) ? v.typedAt : v.replyAt;
    const asked = closedAsk(h, v); // closed: nobody can answer in its chat, so the parent asks it
    if (asked) {
        return { key: `needs@${turn}@${v.question ?? ''}`, text: `Helper "${h.title}" finished with a question for you: ${asked}. It is closed: ask it yourself with set_waiting. ${read}` };
    }
    if (v.outcome === 'needs-you') {
        return needs(`needs@${turn}@${v.question ?? ''}`);
    }
    if (v.outcome === 'exited' || v.outcome === 'stopped') {
        return { key: `${v.outcome}@${v.replyAt ?? 0}`, text: `Helper "${h.title}" stopped: ${v.outcome === 'exited' ? EXITED : STOPPED} ${read}` };
    }
    if (v.outcome !== 'finished' || !v.replyAt) {
        return null;
    }
    if (!isMcp(h) && asksDecision(v.tldr ? `**TLDR:** ${v.tldr}` : v.reply)) {
        return needs(`needs@${turn}@`);
    }
    const said = oneLine(v.tldr || v.reply?.split('\n').find(l => l.trim()) || 'no reply text');

    return { key: `done@${turn}`, text: `Helper "${h.title}" finished: ${said} ${read}` };
}

/** One pass: sends each due note to its running parent. f: liveness facts. -> the helper ids told. */
export async function noticeHelpers(list, f, { send = autoSend, now = Date.now(), registry = helpers } = {}) {

    if (!list.length) { // nothing loaded yet: every helper would look gone
        return [];
    }
    const told = [];
    let changed = !seeded;
    for (const h of registry.values()) {
        const n = list.some(x => x.id === h.id) ? noticeOf(h, helperView(h, list, f, now)) : null;
        if (!n || noticed.get(h.id) === n.key || busy.has(h.id)) {
            continue;
        }
        if (!seeded) {
            noticed.set(h.id, n.key);
            continue;
        }
        const parent = chatIn(list, parentTmux(h))?.id ?? h.parent;
        if (processOf(parent, f).process !== 'running') {
            continue; // held until a write starts the parent again (idle.mjs prepareWrite)
        }
        busy.add(h.id);
        try {
            await send(parent, n.text);
            noticed.set(h.id, n.key);
            told.push(h.id);
            changed = true;
        } catch (e) {
            console.error(`helper ${h.id.slice(0, 8)}: note to its parent not sent yet, tried again next time: ${e.message}`);
        } finally {
            busy.delete(h.id);
        }
    }
    seeded = true;
    if (changed) {
        save().catch(e => console.error(`notices: ${e.message}`));
    }

    return told;
}

function save() {

    if (!savedIn) {
        return Promise.resolve();
    }
    for (const id of noticed.keys()) {
        if (!helpers.has(id)) {
            noticed.delete(id); // forgotten helpers (helpers.mjs pruneHelpers)
        }
    }
    saving = saving.catch(() => {}).then(async () => {
        const file = join(savedIn, 'notices.json'), tmp = `${file}.${process.pid}.tmp`;
        await mkdir(savedIn, { recursive: true });
        await writeFile(tmp, JSON.stringify(Object.fromEntries(noticed)), { mode: 0o600 });
        await rename(tmp, file);
    });

    return saving;
}

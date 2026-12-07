// Stop-hook reply lint: a chat's final reply must carry the "**▸ Topic**" line and the "**TLDR:**" line, and a "· needs you"
// topic must ask something (AskUserQuestion, set_waiting or a Waiting on you block), and a helper whose TLDR leaves a decision
// to the user must have asked it (AskUserQuestion or set_waiting this turn). Blocks once per reply with the fix.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { waitingOn, asksDecision } from './asks.mjs';

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dir = () => process.env.HOMEBASE_DIR ?? join(homedir(), '.claude', 'homebase');

// The last turn of the main thread: its reply text (last text block) and the tools it called. Null without a transcript.
function lastTurn(path) {

    let lines;
    try {
        lines = readFileSync(path, 'utf8').split('\n');
    } catch {
        return null;
    }

    const turn = [];
    for (const l of lines) {
        let e;
        try {
            e = JSON.parse(l);
        } catch {
            continue;
        }
        if (e.isSidechain || (e.type !== 'user' && e.type !== 'assistant')) {
            continue;
        }
        const c = e.message?.content;
        if (e.type === 'user' && (typeof c === 'string' || !Array.isArray(c) || c.some(b => b.type !== 'tool_result'))) {
            turn.length = 0;
        } else {
            turn.push(e);
        }
    }

    const blocks = turn.filter(e => e.type === 'assistant').flatMap(e => (Array.isArray(e.message?.content) ? e.message.content : []).map(b => ({ ...b, uuid: e.uuid })));
    const text = blocks.filter(b => b.type === 'text' && b.text?.trim()).at(-1);

    return text ? { text: text.text, uuid: text.uuid, tools: blocks.filter(b => b.type === 'tool_use').map(b => b.name) } : null;
}

// What is wrong with the reply, as the fix to make; '' when fine.
export function problems({ text, tools }, helper = false) {

    const fix = [];
    const asked = tools.some(t => t === 'AskUserQuestion' || /set_waiting$/.test(t));
    const topic = /^\s*\*\*▸ ([^*\n]+)\*\*/.exec(text)?.[1];
    if (!topic) {
        fix.push('start the reply with the topic line `**▸ <Topic>**` (2–5 words) and a blank line');
    }
    if (!/\*\*TLDR:\*\*/.test(text)) {
        fix.push('end the reply with the line `**TLDR:** <what is true now>. <what the user must do>` (at most 25 words)');
    }
    if (topic && /·\s*needs you\s*$/i.test(topic) && !asked && !waitingOn(text)) {
        fix.push('the topic says `needs you` but no question is asked: call `set_waiting` (or AskUserQuestion) and end the body with a `**Waiting on you:**` block, or drop `· needs you` from the topic');
    }

    if (helper && !asked && asksDecision(text)) {
        fix.push('your report leaves a decision to the user but asks nothing: ask it in your own chat with `set_waiting` (question + options, your pick first) or AskUserQuestion, so it shows as a question; the main chat never relays it');
    }

    return fix.length ? 'Reply format (Homebase rules): ' + fix.join('; ') + '. Send the corrected reply now.' : '';
}

// Whether the session is a work helper (helpers.json, server/helpers.mjs).
function isHelper(id, d) {

    try {
        return JSON.parse(readFileSync(join(d, 'helpers.json'), 'utf8')).some(h => h?.id === id);
    } catch {
        return false;
    }
}

// Hook input → { decision: 'block', reason } or null. One block per reply: the marker holds the last blocked reply.
export function lintDecision(h, d = dir()) {

    if (!SESSION_ID.test(h.session_id ?? '') || h.stop_hook_active || typeof h.transcript_path !== 'string') {
        return null;
    }
    const turn = lastTurn(h.transcript_path);
    const reason = turn && problems(turn, isHelper(h.session_id, d));
    if (!reason) {
        return null;
    }

    const file = join(d, 'replylint', `${h.session_id}.json`);
    try {
        if (JSON.parse(readFileSync(file, 'utf8')).uuid === turn.uuid) {
            return null;
        }
    } catch {}
    try {
        mkdirSync(join(d, 'replylint'), { recursive: true });
        writeFileSync(file, JSON.stringify({ uuid: turn.uuid }));
    } catch {}

    return { decision: 'block', reason };
}

// The POST actions on a session: type into its tmux session, interrupt, /clear, /compact.
import { existsSync } from 'node:fs';
import { stat, readFile, writeFile } from 'node:fs/promises';
import { sessions } from './sessions.mjs';
import { liveSessions } from './entries.mjs';
import { closedNote } from './helpers.mjs';
import * as stream from './stream.mjs';
import { versionWarning, settingsPath, backupSettings } from './setup.mjs';
import { trustNewProject, refuseIfTrustDialog, cancelQuestion, parseDialog, parseQuestion, promptUp, questionOpen, capture, inputLine, inputText, promptBack, freeTextOption, typeAnswer } from './startup.mjs';
import { takeResumed, closedNew, forgetBlank, reopenChat } from './idle.mjs';
import { listTranscripts } from './newproject.mjs';
import { isManual } from './manual.mjs';
import { sent } from './liveness.mjs';
import { claudeLine, rulesFile, tmux, tmuxName, tmuxFor, aliases, clears, tmuxSession, sendSteps, refuseIfLiveElsewhere, ELSEWHERE, sleep, NEW_TMUX, OUR_TMUX, withLock, helpers, freshSession, nearestFolder } from './tmux.mjs';

// Only known sessions, only their recorded cwd.
async function resumable(id) {

    if (!/^[0-9a-f-]{36}$/.test(id ?? '')) {
        throw Object.assign(new Error('bad id'), { status: 400 });
    }

    const s = (await sessions()).find(x => x.id === id);
    if (!s?.cwd) {
        throw Object.assign(new Error('unknown session'), { status: 404 });
    }
    try {
        await stat(s.cwd);
    } catch {
        const near = nearestFolder(s.cwd);
        if (!near) {
            throw Object.assign(new Error(`folder is gone: ${s.cwd}`), { status: 409 });
        }

        return { ...s, cwd: near, wasCwd: s.cwd }; // resumed there; send() tells Claude
    }

    return s;
}

// `/model <alias>` makes Claude Code save the model as the global default; a pick from the chat is for that chat only.
// Returns restore(): waits (up to waitMs) for the top-level "model" in settings.json to change, then puts the old value back (or removes the key).
// The first restore of each server run copies the file first (setup's backupSettings): this is a write the user didn't ask for by name.
// ponytail: a /model typed by hand in the same few seconds gets reverted too; the rest of the file is kept, but reformatted as 2-space JSON
const backedUp = new Set();
export async function keepModelSetting(path = settingsPath(), { waitMs = 5000, nap = sleep } = {}) {

    const read = async () => JSON.parse(await readFile(path, 'utf8'));
    const old = await read();
    const had = 'model' in old;

    return async () => {
        for (let waited = 0; waited <= waitMs; waited += 250) {
            const now = await read();
            if (now.model !== old.model || 'model' in now !== had) {
                if (had) {
                    now.model = old.model;
                } else {
                    delete now.model;
                }
                if (!backedUp.has(path)) {
                    backupSettings(path);
                    backedUp.add(path);
                }
                await writeFile(path, JSON.stringify(now, null, 2) + '\n');

                return true;
            }
            await nap(250);
        }

        return false;
    };
}

// Appended where the screen didn't parse (no input box, a question we can't read): a newer Claude Code is the likely cause
const versionNote = () => (versionWarning() ? ` (${versionWarning()})` : '');
const conflict = msg => Object.assign(new Error(msg), { status: 409 });
// The tmux a chat types into. Refused when the registry shows another chat in it: a /clear made that tmux the other chat's,
// and keys meant for this one would land there. ponytail: never redirected; the page already follows clearedFrom to the successor
const targetOf = (id, live) => {
    const name = tmuxFor(id, aliases, live);
    if (live && [...live].some(([other, t]) => other !== id && t === name)) {
        throw conflict('This chat was cleared and continues as another chat — open that one');
    }
    return name;
};
const BOOT_MS = 30_000;
const COMPACTING = /^\S Compacting conversation…/m; // its spinner line, tests/fixtures/pane-compacting.txt
export const NEEDS_CLICK = 'Claude is showing a question that typing can\'t answer: pick one of its options on the card above';

export const ANSWER_FIRST = 'Claude is asking a question: answer it in the chat first';

// Types `text` into the session's tmux, starting one (claude --resume) when none runs. Claude Code's registry (reg) says
// which tmux a live session is in; without a registry, a dead tmux plus a fresh transcript write means another terminal.
// typed: the user wrote this text, so an open question or permission prompt is declined (Esc) for it; a button's canned
// message is refused instead, as declining would reject the tool and interrupt the turn behind the user's back.
// A question with a text box ("Type something.") is answered there by one typed line; answered() tells the caller so.
export async function send(id, text, session = null, { tm = tmux, nap = sleep, reg = liveSessions, waitMs = BOOT_MS, after = null, typed = false, answered = null } = {}) {

    const h = helpers.get(id);
    if (h?.closedAt) { // a closed helper is read-only: a send would resume it
        throw conflict(closedNote(h));
    }
    // a helper with no tmux of its own runs as a stream-json child (server/stream.mjs); one stepped into in tmux goes on below
    if (h && stream.streamDriver() && !(await tm(['has-session', '-t', `=${tmuxName(id)}`]).then(() => true, () => false))) {
        await stream.send(h, text, { typed, tm }).catch(e => { sent.delete(id); throw e; }); // undelivered: nothing is on its way
        return tmuxName(id);
    }
    session ??= await resumable(id);
    const live = await reg();
    const first = targetOf(id, live);
    sendSteps(first, text); // an empty message is refused before anything is touched

    return withLock(first, async () => {

        if (live?.has(id) && !OUR_TMUX.test(live.get(id) ?? '')) {
            throw conflict(ELSEWHERE);
        }

        let name = first;
        let started = false;
        try {
            await tm(['has-session', '-t', `=${name}`]);
        } catch {
            if (live?.has(id)) {
                throw conflict(ELSEWHERE); // running in a cc-* tmux this server can't see
            }
            aliases.delete(id); // the aliased tmux session is gone: start one of its own
            name = tmuxName(id);
            if (!live) {
                refuseIfLiveElsewhere(Date.now() - session.updated);
            }
            await tm(['new-session', '-d', ...tmuxSession(id, session.cwd)]);
            started = true;
            await waitForPrompt(name, { tm, nap, waitMs });
        }
        if (!started && takeResumed(id)) { // opening the chat just resumed it (idle.mjs): its Claude may still be booting
            await waitForPrompt(name, { tm, nap, waitMs });
        }

        await refuseIfTrustDialog(name, { tm });
        if (!started) {
            await closePanel(name, { tm, nap }); // typing into a panel left open would go nowhere
        }
        // a dialog Esc can't decline ("Switch model?"), or asking with no question on screen to cancel: typing would land
        // in whatever dialog is up instead
        const pane = started ? '' : await capture(name, tm);
        const steps = sendSteps(name, started && session.wasCwd ? `Your previous folder ${session.wasCwd} is gone; you now run in ${session.cwd}.\n${text}` : text);
        // one typed line goes into the question's own text box, wherever Claude's footer sits (status lines under it can hide it from questionOpen)
        const viaTextBox = !started && freeTextOption(pane) >= 0 && steps.length === 2 && !steps[0].at(-1).startsWith('/');
        if (!started && !questionOpen(pane) && parseQuestion(pane) && !viaTextBox) {
            throw conflict(NEEDS_CLICK);
        }
        // Claude queues what's typed during a compaction with no text in the transcript, so the page can't show it (it turns
        // "not confirmed"); a /compact from another page would run a second compaction after it. holdSend sends a message after.
        if (COMPACTING.test(pane)) {
            throw Object.assign(conflict('Claude is compacting the conversation: send again when it\'s done'), { compacting: true });
        }
        // (asking with the input box back is a stale marker: a permission prompt answered, its tool still running)
        if (!started && session.asking && !viaTextBox && !questionOpen(pane) && !promptBack(pane)) {
            throw conflict(`Claude is asking something Homebase can't see: answer it in the terminal${versionNote()}`);
        }
        if (!typed && questionOpen(pane)) {
            throw conflict(ANSWER_FIRST);
        }
        if (viaTextBox) {
            await typeAnswer(name, text, { tm, nap });
            answered?.();
        } else {
            await cancelQuestion(name, { tm, nap });
            await typeSteps(name, steps, { tm, nap });
        }
        await after?.(name); // still under the lock

        return name;
    });
}

// chat id -> the message held while its Claude compacts ({ text, error }); an error stays 10 minutes, for the page to show
const held = new Map();
export const heldOf = id => (held.has(id) ? { error: held.get(id).error } : null);

// A send refused for a compaction (err.compacting) is kept instead, and typed through send() once the pane's compacting line
// is gone: polled every pollMs, given up after giveUpMs. Another message for the chat joins the held one. Resolves when done.
// ponytail: a message joining while the delayed send is already typing is lost from the join (it comes in the next transcript only if typed again)
export function holdSend(id, text, opts = {}, { pollMs = 3000, giveUpMs = 600_000, session = null } = {}) {

    const mine = held.get(id);
    if (mine && !mine.error) {
        mine.text += `\n${text}`;

        return mine.run;
    }

    const entry = { text, error: null, run: null };
    held.set(id, entry);
    entry.run = (async () => {
        const until = Date.now() + giveUpMs;
        for (;;) {
            try {
                await send(id, entry.text, session, opts);
                held.delete(id);

                return;
            } catch (e) {
                if (!e.compacting || Date.now() >= until) {
                    entry.error = e.compacting ? 'Claude kept compacting, so the message was not sent' : e.message;
                    break;
                }
            }
            await sleep(pollMs);
        }
        setTimeout(() => held.get(id) === entry && held.delete(id), 600_000).unref();
    })();

    return entry.run;
}

// The chat's Claude runs in two of Homebase's tmux sessions (send uses the newest): a note naming the older ones to close, else null.
// ponytail: no Close button; the note gives the tmux command
export async function runningTwice(id, reg = liveSessions) {

    const older = (await reg())?.twice?.get(id);

    return older?.length ? `This chat is running twice; sent to the newest. Close the older one: tmux kill-session -t ${older.join(' / ')}` : null;
}

// tmux name -> text a refused send left typed in Claude's input box
const leftTyped = new Map();

// Enter goes separately, later, so Claude doesn't treat it as part of the typed/pasted text; and not into a dialog that
// opened meanwhile (the text stays in the input box, and sending the same text again only presses Enter); and not when the
// box held text before ours (a prompt Claude put back after an Esc before its reply, or a leftover from typing in the
// terminal): Enter would send both as one message. Ours is erased again and the send refused.
// ponytail: a multi-line paste isn't erased; the leftover stays, as clearing it would lose text the user may want
async function typeSteps(name, steps, { tm = tmux, nap = sleep } = {}) {

    const text = steps[0].at(-1);
    const left = leftTyped.get(name);
    leftTyped.delete(name);
    if (left === text) {
        steps = steps.slice(-1);
    }

    for (const args of steps) {
        if (args.at(-1) === 'Enter') {
            await nap(300);
            const pane = await capture(name, tm);
            if (questionOpen(pane)) {
                leftTyped.set(name, text);
                throw conflict('A question showed up while typing: check it, then send again');
            }
            let box = inputText(pane);
            for (let tries = 0; box !== null && !oursFirst(box, text) && tries < 2; tries++) { // a busy Claude draws late
                await nap(400);
                box = inputText(await capture(name, tm));
            }
            if (box !== null && !oursFirst(box, text)) {
                if (steps.length === 2) { // one typed line: one BSpace per character
                    await tm(['send-keys', '-t', name, ...Array([...new Intl.Segmenter().segment(text.replace(/\\;$/, ';'))].length).fill('BSpace')]);
                }
                throw conflict(`Claude's input box already held text, so this was not sent (it would have merged with it): "${box.slice(0, 80)}". Send or clear that text in the terminal, then send again`);
            }
        }
        await tm(args);
    }
}

// Whether Claude's input box text starts with what was just typed, rather than with text that was there before; a long
// paste shows as a placeholder, and a busy Claude may not have drawn all of it yet
const squash = s => s.replace(/\\;$/, ';').replace(/\s+/g, '');
const oursFirst = (box, text) => {
    const shown = squash(box).slice(0, 30), ours = squash(text).slice(0, 30);
    return /^\[Pastedtext/.test(shown) || ours.startsWith(shown) || shown.startsWith(ours);
};

// Polls until Claude's prompt (or a startup dialog, which the caller handles) shows. -> the pane; 504 after waitMs
async function waitForPrompt(name, { tm = tmux, nap = sleep, waitMs = BOOT_MS } = {}) {

    for (let waited = 0; waited < waitMs; waited += 500) {
        await nap(500);
        const pane = await capture(name, tm);
        if (promptUp(pane) || parseDialog(pane)) {
            return pane;
        }
    }

    throw Object.assign(new Error(`Claude started but its prompt didn't show within ${waitMs / 1000}s${versionNote()}`), { status: 504 });
}

// A new project's chat before its transcript exists: typed into its cc-new-<name> tmux session, if that is running.
// Closed as idle meanwhile (server/idle.mjs): started again first, fresh in its folder (Claude has written no transcript, so
// there is nothing to resume), or resumed when a transcript did appear. -> the tmux it was typed into.
export async function sendToNew(name, text, { tm = tmux, nap = sleep, dir = null, exists = existsSync, transcripts = listTranscripts } = {}) {

    if (!NEW_TMUX.test(name ?? '')) {
        throw Object.assign(new Error('bad tmux name'), { status: 400 });
    }

    let target = name;
    await withLock(name, async () => {
        try {
            await tm(['has-session', '-t', `=${name}`]);
        } catch {
            const [id, c] = (dir && closedNew(name)) || [];
            if (!c || !exists(c.cwd)) {
                throw conflict(`${name} isn't running`);
            }
            if ((await transcripts(c.cwd)).includes(`${id}.jsonl`)) {
                target = tmuxName(id);
                await reopenChat(dir, id, { tm, exists }); // ponytail: locks cc-<id8>, not this name
            } else {
                await tm(['new-session', '-d', '-s', name, '-x', '200', '-y', '50', '-c', c.cwd, 'zsh', '-lic', claudeLine('', rulesFile(), { manual: isManual(id) })]);
                await trustNewProject(name, c.cwd, { tm, nap });
            }
            await forgetBlank(dir, name, transcripts); // only now: a failed start leaves it closed
            await waitForPrompt(target, { tm, nap });
            takeResumed(id);
        }

        await refuseIfTrustDialog(target, { tm });
        await cancelQuestion(target, { tm, nap });
        await typeSteps(target, sendSteps(target, text), { tm, nap });
    });
}

// Escape interrupts Claude's turn, so queued messages are handled right away. Only in our own tmux session.
export async function interrupt(id, { tm = tmux, reg = liveSessions } = {}) {

    await resumable(id);
    const h = helpers.get(id);
    if (h && stream.streamDriver() && !(await tm(['has-session', '-t', `=${tmuxName(id)}`]).then(() => true, () => false))) {
        return stream.interrupt(h);
    }
    const name = targetOf(id, await reg());

    await withLock(name, async () => {
        try {
            await tm(['has-session', '-t', `=${name}`]);
        } catch {
            throw conflict("Session isn't running in Homebase's tmux");
        }

        await tm(['send-keys', '-t', name, 'Escape']);
    });
}

// /compact needs an idle Claude: mid-turn it would queue behind the work, and while asking it would answer the question.
export function refuseIfBusy(s) {
    if (s.state?.status === 'working' || s.asking) {
        throw Object.assign(new Error('busy'), { status: 409 });
    }
}

// Typed after /compact by auto-compact and the + menu alike: what the summary keeps.
export const COMPACT_INSTRUCTIONS = "Keep it short (under 400 words): the user's open requests, decisions and preferences stated in this chat, work in progress and running helpers with what each does, open questions waiting on the user, and key file paths and commit ids. Drop finished work details, tool output and anything already in the repo or the commit history.";

// Types /compact (same checks as send). Unlike /clear the session id stays, so nothing is remembered.
export async function compactChat(id) {

    const s = await resumable(id);
    refuseIfBusy(s);

    await send(id, `/compact ${COMPACT_INSTRUCTIONS}`, s);
}

// Types /clear (same checks as send) and remembers it, so the next session list maps the new transcript to this tmux session.
// A chat whose Claude a `cd` moved (cwd is not home) gets a new Claude in its home instead, in the same tmux: /clear would start there.
export async function clearChat(id, { tm = tmux, session = null, reg = liveSessions } = {}) {

    const s = session ?? await resumable(id);
    const c = { from: id, tmux: targetOf(id, await reg()), cwd: s.cwd, clearedAt: Date.now() };
    if (s.home && s.cwd !== s.home && !helpers.has(id)) {
        refuseIfBusy(s);
        Object.assign(c, { cwd: s.home });
        await withLock(c.tmux, async () => {
            await tm(['kill-session', '-t', `=${c.tmux}`]).catch(() => { throw conflict("Not running in Homebase's tmux"); });
            clears.push(c);
            await tm(['new-session', '-d', ...freshSession(c.tmux, s.home)]);
        });

        return;
    }
    clears.push(c);
    try {
        c.tmux = await send(id, '/clear', s, { typed: true }); // send may have replaced a dead aliased tmux session
    } catch (e) {
        clears.splice(clears.indexOf(c), 1);
        throw e;
    }
}

// Lines as a chat bubble shows them: no right-edge ↓ scroll marker, no "Esc to close" footer, dedented. -> text or null
function tidy(lines) {

    const kept = lines.map(l => l.replace(/\s+[↑↓]$/, '').trimEnd()).filter(l => !/Esc to (close|cancel|go back)/.test(l));
    const pad = Math.min(...kept.filter(l => l.trim()).map(l => l.match(/^ */)[0].length));

    return kept.map(l => l.slice(pad)).join('\n').replace(/\n{3,}/g, '\n\n').trim() || null;
}

// A slash command's full-screen panel (/usage, /status, /config, /help, /model, /resume…; tests/fixtures/pane-*.txt): the
// lines under its ▔ top rule, with no input box below and no question the card can answer ("Switch model?" has a ▔ too). -> text or null
export function panelText(pane) {

    const lines = String(pane ?? '').split('\n');
    const top = lines.findLastIndex(l => /^\s*▔{3,}/.test(l));
    if (top < 0 || inputLine(lines.slice(top)) >= 0 || parseQuestion(pane)) {
        return null;
    }

    return tidy(lines.slice(top + 1));
}

// What a command printed under its echoed "❯ /cmd" (/context, /model opus…) down to the input box; a right-aligned
// notice just above the box ("✔ Update installed") left out. -> text or null
export function commandOutput(pane, cmd) {

    const lines = String(pane ?? '').split('\n');
    const input = inputLine(lines);
    const echo = lines.slice(0, Math.max(input, 0)).findLastIndex(l => l.trimEnd() === `❯ ${cmd}`);
    if (input < 0 || echo < 0) {
        return null;
    }
    const out = lines.slice(echo + 1, input - 1).map(l => l.replace(/^(\s*)⎿/, '$1 '));
    if (/^ {40}/.test(out.at(-1) ?? '')) {
        out.pop();
    }

    return tidy(out);
}

const PANEL_STUCK = "A Claude Code panel is open in this chat and Esc didn't close it: press Stop, or close it in the terminal";

// Presses Esc while a panel is open, up to three times (/config's first Esc only leaves its search box); 409 if it stays.
async function closePanel(name, { tm = tmux, nap = sleep } = {}) {

    for (let tries = 0; tries < 3; tries++) {
        if (panelText(await capture(name, tm)) === null) {
            return;
        }
        await tm(['send-keys', '-t', `=${name}:`, 'Escape']);
        await nap(400);
    }
    if (panelText(await capture(name, tm)) !== null) {
        throw conflict(PANEL_STUCK);
    }
}

// After typing a slash command: waits (up to waitMs) for Claude's prompt or a panel. A panel's text is read, then it is
// closed so the chat stays usable; at the prompt, what the command printed. -> { text, pick, stuck? } or null (nothing to
// show, or still busy: a running /compact never gets an Esc). pick: a picker (a ❯ selection) whose choice can't be made from here.
export async function settleCommand(name, cmd, { tm = tmux, nap = sleep, waitMs = 3000 } = {}) {

    for (let t = 0; t < waitMs; t += 250) {
        await nap(250);
        const pane = await capture(name, tm);
        const lines = pane.split('\n');
        const input = inputLine(lines);
        if (panelText(pane) !== null) {
            await nap(500); // a panel that loads (/usage) fills in
            const text = panelText(await capture(name, tm)) ?? panelText(pane);
            const result = { text, pick: text.includes('❯') };
            try {
                await closePanel(name, { tm, nap });
            } catch (e) {
                result.stuck = e.message;
            }

            return result;
        }
        if (input >= 0 && lines[input].replace(/^[│\s]*[❯>]|│\s*$/g, '').trim() !== cmd) { // submitted, not still in the box
            const text = commandOutput(pane, cmd);
            if (/^[·✢✳✶✻✽*] \S.*…/m.test(text ?? '')) {
                continue; // its spinner ("· Imagining…"): /context still counting
            }

            return text ? { text, pick: false } : null;
        }
    }

    return null;
}

export { promptUp }; // lives in startup.mjs, with the dialogs it tells apart

// Kills the chat's Homebase tmux session and resumes it, so Claude reloads (e.g. an edited homebase-rules.md). Refused while Claude
// is busy. No live-elsewhere check: Homebase closed the old one itself. Answers once the new Claude shows its prompt.
export async function restartChat(id, { tm = tmux, nap = sleep, waitMs = 20_000, session = null, reg = liveSessions } = {}) {

    const s = session ?? await resumable(id);
    refuseIfBusy(s);
    const old = targetOf(id, await reg());

    return withLock(old, async () => {
        try {
            await tm(['has-session', '-t', `=${old}`]);
        } catch {
            throw conflict("Not running in Homebase's tmux");
        }

        await tm(['kill-session', '-t', `=${old}`]);
        aliases.delete(id);
        const name = tmuxName(id);
        await tm(['new-session', '-d', ...tmuxSession(id, s.home ?? s.cwd)]); // where the chat was started, not where a cd left it
        await waitForPrompt(name, { tm, nap, waitMs });

        return name;
    });
}

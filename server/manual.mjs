// Manual-mode chats: the user drives them. One session id per line in manual-chats (Homebase dir), so a resume keeps the rule.
import { readFileSync, appendFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const MANUAL_RULE = 'Manual mode: the user drives this chat. Discuss the issue with them, answer questions, and when they ask for a plan, use the grilling skill to interview them, and write the plan together. Change code, commit or start helpers only after they say go.';

// What the first typed message into a self-running chat carries, since the rule otherwise only arrives at chat start
export const MANUAL_SWITCH = `${MANUAL_RULE} Stay in manual mode until the user asks to leave it; then run \`homebase manual off\` and carry on with your task.`;

const dir = () => process.env.HOMEBASE_DIR ?? join(homedir(), '.claude', 'homebase');
const ids = (file = 'manual-chats') => {
    try {
        return new Set(readFileSync(join(dir(), file), 'utf8').split('\n').filter(Boolean));
    } catch {
        return new Set();
    }
};
const mark = (file, id) => {

    if (/^[A-Za-z0-9-]{8,64}$/.test(id ?? '') && !ids(file).has(id)) {
        mkdirSync(dir(), { recursive: true });
        appendFileSync(join(dir(), file), `${id}\n`, { mode: 0o600 });
    }
};

export const isManual = id => !!id && ids().has(id);
export const markManual = id => mark('manual-chats', id);

// Feature chats (Start feature): their session ids in feature-chats, so a resume keeps homebase-rules-feature.md
export const isFeature = id => !!id && ids('feature-chats').has(id);
export const markFeature = id => mark('feature-chats', id);

// A chat that runs on its own (a helper, or one Homebase started for an issue or MR: tmux cc-new-<project>[-review]-<iid>) switches
// when the user types into it; a chat the user opened and drives (the main chat, a new project) never does.
// ponytail: the tmux name is lost when that tmux dies and the chat is resumed as cc-<id8>; a new project named "x-12" looks like issue 12
export const switchesToManual = (s, helper) => !!s && !s.manual && (!!helper || /^cc-new-.+-(review-)?\d+$/.test(s.tmux ?? ''));

export function unmarkManual(id) {

    if (isManual(id)) {
        const rest = [...ids()].filter(x => x !== id);
        writeFileSync(join(dir(), 'manual-chats'), rest.map(x => `${x}\n`).join(''), { mode: 0o600 });
    }
}

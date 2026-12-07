import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { lintDecision } from '../../server/replylint.mjs';

const d = mkdtempSync(join(tmpdir(), 'hb-'));
const sid = '11111111-2222-3333-4444-555555555555';
const user = { type: 'user', message: { content: 'go' } };
const say = (text, uuid, extra = []) => [{ type: 'assistant', uuid, message: { content: [...extra, { type: 'text', text }] } }];
const tool = name => ({ type: 'tool_use', name, input: {} });
let n = 0;
const stop = (entries, extra = {}) => {
    const path = join(d, `t${n++}.jsonl`);
    writeFileSync(path, entries.map(e => JSON.stringify(e)).join('\n'));
    return lintDecision({ session_id: sid, transcript_path: path, ...extra }, d);
};
const good = '**▸ Done thing**\n\nBody.\n\n**TLDR:** All good.';

assert.equal(stop([user, ...say(good, 'a')]), null, 'complete reply passes');

const b = stop([user, ...say('Just text.', 'b')]);
assert.equal(b.decision, 'block');
assert.match(b.reason, /topic line.*TLDR/);
assert.equal(stop([user, ...say('Just text.', 'b')]), null, 'same reply a second time passes');
assert.equal(stop([user, ...say('Again no.', 'c')], { stop_hook_active: true }), null, 'stop_hook_active passes');
assert.match(stop([user, ...say('Other bad.', 'e')]).reason, /topic/, 'a new reply is linted again');

const needs = '**▸ Pick · needs you**\n\nQ?\n\n**TLDR:** Pick one.';
assert.match(stop([user, ...say(needs, 'f')]).reason, /set_waiting/, 'needs you without a question');
assert.equal(stop([user, ...say(needs, 'g', [tool('mcp__homebase__set_waiting')])]), null, 'set_waiting counts');
assert.equal(stop([user, ...say(needs, 'h2', [tool('AskUserQuestion')])]), null, 'AskUserQuestion counts');
assert.equal(stop([user, ...say(needs + '\n\n**Waiting on you:** About x. Happened y. Which one?\n1. A: a', 'i')]), null, 'Waiting on you block counts');

const report = '**▸ Rebase done**\n\nRebased, not pushed.\n\n**TLDR:** Rebase is intact. Tell me whether to force-push to the MR branch.';
assert.equal(stop([user, ...say(report, 'p')]), null, 'a main chat may leave a decision in its TLDR');
writeFileSync(join(d, 'helpers.json'), JSON.stringify([{ id: sid }]));
assert.match(stop([user, ...say(report, 'q')]).reason, /decision.*set_waiting/, 'a helper leaving a decision without asking is blocked');
assert.equal(stop([user, ...say(report, 'r', [tool('mcp__homebase__set_waiting')])]), null, 'a helper that asked passes');
assert.equal(stop([user, ...say(good, 's')]), null, 'a helper with a plain report passes');
assert.match(stop([user, ...say(report.replace('Tell me whether to force-push to the MR branch.', 'Force-push now?'), 't')]).reason, /decision/, 'a TLDR question counts');

assert.equal(stop([user, { type: 'assistant', uuid: 'j', message: { content: [tool('Bash')] } }]), null, 'tool-only turn is skipped');
assert.equal(stop([user, { ...say('bad', 'k')[0], isSidechain: true }]), null, 'sidechain turns are skipped');
assert.equal(stop([user, ...say(good, 'l'), user, { type: 'assistant', uuid: 'm', message: { content: [tool('Bash')] } }]), null, 'only the last turn counts');
assert.equal(lintDecision({ session_id: sid, transcript_path: '/nope' }, d), null, 'no transcript: pass');
console.log('replylint ok');

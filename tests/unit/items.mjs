import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { workItems, tmuxArgs, repoName, gateRuns, gateFor, toGate, sameRepo } from '../../server.mjs';
import { rowOf } from '../../server/items.mjs';
import { loadStore, record, seeds, flush, seedForge } from '../../server/store.mjs';
import { HOLD_MS, saveSent, loadSent } from '../../server/once.mjs';
import { open, mr, agent, nextOf, actOf } from './helpers.mjs';

assert.equal(nextOf({ state: 'merged' }, { status: 'running', stage: 1 }), 'Merged');
assert.equal(nextOf(open(), { status: 'running', stage: 2, description: 'Rebase !7' }), 'Rebase !7 is verifying…');
assert.equal(nextOf(open(), { status: 'running', stage: 2, description: 'Rebase !7', step: 'running unit tests' }), 'running unit tests');
{
    const { stepOf } = await import('../../server.mjs');
    assert.equal(stepOf({ name: 'Bash', input: { command: 'npm test\nmore' } }), 'running unit tests');
    const { plainCommand } = await import('../../web/src/lib/text.ts');
    assert.deepEqual([
        'while pgrep -f "run.mjs" >/dev/null; do sleep 5; done', 'node tests/browser/run.mjs', 'node test.mjs', './check-types.sh', 'git rebase main', 'git push origin x',
        "sed -i '' 's/a/b/' public/app.js", 'cat server/items.mjs', 'rg foo', 'git grep x', 'glab mr list', 'curl -s x', 'until grep -q "passed" /tmp/log; do sleep 2; done',
        'python3 - <<\'EOF\'', 'zsh /private/tmp/x/run-it.sh', 'cd /r && git commit -m x', 'node shot.mjs --screenshot'
    ].map(plainCommand), [
        'waiting for browser tests', 'running browser tests', 'running unit tests', 'type-checking', 'rebasing', 'pushing',
        'editing app.js', 'reading items.mjs', 'searching', 'searching', 'calling GitLab', 'calling an API', 'waiting',
        'running python', 'running run-it.sh', 'committing', 'taking screenshots'
    ]);
    assert.equal(stepOf({ name: 'Bash', input: { command: 'npm test', description: 'Run the unit tests' } }), 'run the unit tests');
    assert.equal(stepOf({ name: 'Edit', input: { file_path: '/x/src/login.js' } }), 'editing login.js');
    assert.equal(stepOf({ name: 'mcp__x__y', input: {} }), 'using mcp__x__y');
}
assert.equal(nextOf(null, { status: 'stopped' }), 'Helper stopped — Continue resumes it');
const at = new Date(Date.UTC(2026, 0, 1, 12, 0)).getTime();
const hm = new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
assert.equal(nextOf(null, { status: 'stopped', stopReason: 'api-error', updated: at }), `Helper stopped: API error at ${hm} — Continue resumes it`);
assert.equal(nextOf(null, { status: 'stopped', stopReason: 'rate-limit', updated: at }), `Helper stopped: rate limit hit at ${hm} — Continue resumes it`);
{
    const next = (stopReason, updated) => rowOf(null, { status: 'stopped', stopReason, updated }, { title: 'T', now: 11 * 60_000 }).next;
    assert.equal(next('closed'), 'Helper stopped: its chat was closed — Continue resumes it');
    assert.equal(next('silent', 60_000), 'No output for 10m — may still be working · Continue nudges it');
    assert.match(next('api-error', at), /^Helper stopped: API error/);
}
assert.equal(nextOf(null, { status: 'done', outcome: 'Nothing left to push.', updated: at }).startsWith(`Helper finished: Nothing left to push (${hm})`), true);
assert.equal(nextOf(open({ ready: true }), { status: 'done', outcome: 'Nothing left to push.', updated: at }).endsWith(` · Helper finished: Nothing left to push (${hm})`), true);
assert.equal(nextOf(open({ changes: true, reviewers: ['Ann'] }), null), 'Address review comments from Ann');
assert.equal(nextOf(open({ changes: true, reviewers: ['Ann'], changesBy: ['bob'] }), null), 'Address review comments from bob');
assert.equal(nextOf(open({ reviewers: ['Ann', 'Bo'] }), { status: 'done' }), 'Waiting for review by Ann, Bo');
assert.equal(nextOf(open(), null), 'Needs a reviewer');
assert.equal(nextOf(open({ ready: true }), null), 'Approved — merge it');
assert.equal(nextOf(open({ ready: true, approvedBy: ['Ann'] }), null), 'Approved by Ann — merge it', 'says who approved it');
assert.equal(nextOf(open({ ci: 'failing' }), null), 'Pipeline failing');
assert.equal(nextOf(open({ ci: 'running' }), null), 'Pipeline running');
assert.equal(nextOf(open({ draft: true }), null), 'Ready except draft: mark ready');
console.log('ok next');

const items = workItems([
    { id: 's1', project: 'p', prs: [{ url: mr(1), at: 10 }, { url: mr(2), at: 20 }], agents: [
        agent('impl1', 5, { prs: [mr(1)], tldr: 'old' }),
        agent('fix1', 30, { description: 'Address comments on !1', tldr: 'new' }),
        agent('sim', 40, { description: 'Simulate accountant' }),
        agent('wip', 50, { status: 'running', stage: 1, description: 'Implement #9' })
    ] },
    { id: 's2', project: 'p', prs: [{ url: mr(2), at: 25 }], agents: [] }
], url => (url === mr(1) ? { state: 'merged', title: 'One' } : open({ reviewers: ['Ann'] })));
assert.deepEqual(items.map(i => [i.key, i.sessionId, i.column, i.stageLabel, i.updated]), [
    [mr(1), 's1', 'done', 'Merged', 30],
    [mr(2), 's2', 'review', 'Review', 25],
    ['wip', 's1', 'doing', 'Implement', 50]
]);
assert.deepEqual([items[0].title, items[0].tldr, items[0].activity.map(x => x.id)], ['One', 'new', ['impl1']]);
assert.equal(items[1].next, 'Waiting for review by Ann');
// tracker "Build faction perks simulator": done without an MR stays visible for 2 h as "finished", then drops
const perks = now => workItems([{ id: 'm', project: 'tracker', prs: [], agents: [agent('perks', 0, { description: 'Build faction perks simulator' })] }], () => null, now);
assert.deepEqual(perks(3600_000).map(i => [i.key, i.column, i.next]), [['perks', 'finished', 'Finished without an MR']]);
assert.deepEqual(perks(3 * 3600_000), []);
// a row renamed by SendMessage keeps its spawn description as the tooltip
assert.deepEqual(workItems([{ id: 'm', project: 'p', prs: [], agents: [agent('r', 0, { description: 'Also rebase', firstDescription: 'Fix login' })] }], () => null, 0)
    .map(i => [i.title, i.firstTitle]), [['Also rebase', 'Fix login']]);
const one = prOf => workItems([{ id: 's', project: 'p', prs: [{ url: mr(5), at: 1 }], agents: [] }], prOf, 0, new Map())[0];
assert.deepEqual((({ column, stageLabel, action }) => [column, stageLabel, action.kind])(one(() => open({ ready: true }))), ['ready', 'Approved', 'merge'], 'mergeable without a gate run: Merge, no gate step');
// approved by a reviewer: Merge without the gate; while something still stops the merge, that reason and no Review button
const approved = one(() => open({ ready: true, approved: true, sha: 'abc1234' }));
assert.deepEqual([approved.column, approved.stageLabel, approved.action?.kind], ['ready', 'Approved', 'merge']);
const waiting = one(() => open({ approved: true, ci: 'running' }));
assert.deepEqual([waiting.column, waiting.next, waiting.action, waiting.note], ['review', 'Pipeline running', null, null]);
assert.deepEqual((({ column, stageLabel, next }) => [column, stageLabel, next])(one(() => ({ state: 'closed' }))), ['closed', 'Closed', 'Closed without merging']);
const verifying = workItems([{ id: 's', project: 'p', prs: [], agents: [agent('v', 1, { status: 'running', stage: 2 })] }], () => null, 0, new Map());
assert.deepEqual(verifying.map(i => i.stageLabel), ['Verify']);
// forge-seeded MRs: deduped against transcript URLs, bound to the project's newest session, others' projects untouched
const forged = workItems([
    { id: 'old', project: 'p', updated: 1, prs: [{ url: mr(1), at: 5 }], agents: [] },
    { id: 'new', project: 'p', updated: 9, prs: [], agents: [] },
    { id: 'q', project: 'q', updated: 99, prs: [], agents: [] }
], () => open(), 0, new Map(), [{ url: mr(1), project: 'p' }, { url: mr(7), project: 'p' }, { url: mr(7), project: 'p' }]);
assert.deepEqual(forged.map(i => [i.key, i.sessionId, i.column]), [[mr(1), 'old', 'review'], [mr(7), 'new', 'review']]);
// Rebase: a GitLab MR that is only behind asks GitLab (kind rebase, the chat message kept as the fallback); a conflicted one asks the chat
{
    const rows = (blocked, more) => workItems([{ id: 's', project: 'p', prs: [{ url: mr(71), at: 1 }], agents: [] }], () => open({ blocked, branch: 'b71', ...more }), 10, new Map());
    const [behind] = rows('rebase'), [conflicted] = rows('conflict');
    // behind and nothing else in the way: Ready to merge, the one Merge button (the queue rebases it)
    assert.deepEqual((([r]) => [r.column, r.action.kind, r.action.label])(rows('rebase', { approved: true })), ['ready', 'merge', 'Merge']);
    assert.equal(behind.action.kind, 'rebase');
    assert.match(behind.action.message, /^Rebase !71 .*onto its target/);
    assert.deepEqual([conflicted.action.kind, conflicted.action.helper, conflicted.action.label], ['helper', 'conflict', 'Rebase']);
}

// a silent subagent (no helperSession) gets no row; a silent helper keeps its Continue
{
    const rows = extra => workItems([{ id: 's', project: 'p', prs: [], agents: [agent('x', 10, { status: 'stopped', stopReason: 'silent', description: 'Gate: code-review', ...extra })] }], () => null, 10, new Map());
    assert.equal(rows({}).length, 0);
    assert.equal(rows({ helperSession: 'h1' })[0].column, 'needs-you');
}
// a stopped agent retried by a later one with the same description no longer offers Continue on the MR
{
    const review = () => ({ state: 'open', reviewers: ['Ann'], issue: '7', branch: 'b7' });
    const desc = 'Implement #7 confirm';
    const [row] = workItems([{ id: 's', project: 'p', prs: [{ url: mr(70), at: 1 }], agents: [
        agent('dead', 10, { status: 'stopped', stopReason: 'api-error', description: desc }),
        agent('retry', 20, { description: desc })
    ] }], () => review(), 30, new Map());
    assert.equal(row.agentStatus, null);
    assert.equal(row.next, 'Waiting for review by Ann');
}

// pracsys !1858: a helper the main chat started in its main checkout cd'd into the MR's worktree, rebased it and runs the tests
// in the background; GitLab still says conflict until the push, and the transcript's branch is the checkout it started in
{
    const conflict = () => open({ blocked: 'conflict', branch: '2284-x', issue: '2284' });
    const main = { id: 'm', project: 'p', prs: [{ url: mr(58), at: 1 }], agents: [] };
    const row = (chat, sent) => workItems([main, { id: 'h', project: 'p', prs: [], agents: [], branch: 'supplier-automation', status: 'idle', ...chat, state: { status: chat.status ?? 'idle' } }], conflict, 10, new Map(), [], new Map(), () => null, sent)
        .find(i => i.pr === mr(58));
    const busy = row({ status: 'working', head: '2284-x', step: 'running tests' });
    assert.deepEqual([busy.column, busy.next, busy.action], ['doing', 'Running tests', null]);
    assert.equal(row({ status: 'working', head: 'main' }).column, 'needs-you', 'a chat on another branch works on something else');
    assert.equal(row({ status: 'waiting', head: '2284-x' }).column, 'needs-you', 'done working: the MR state counts again');

    // what the chat reported (homebase status) links it to the MR from any folder and says what it does
    const doing = { phase: 'doing', mr: mr(58), text: 'Rebasing onto main', at: 5 };
    assert.deepEqual((r => [r.column, r.next, r.action])(row({ status: 'working', head: 'main', report: doing })), ['doing', 'Rebasing onto main', null]);
    assert.equal(row({ status: 'working', head: 'main', report: { ...doing, mr: mr(59) } }).column, 'needs-you', 'about another MR');
    const asks = row({ status: 'waiting', report: { phase: 'needs-you', mr: mr(58), text: 'Keep both migrations?', at: 5 } });
    assert.deepEqual([asks.column, asks.askedBy, asks.next.startsWith('Asks: Keep both migrations?')], ['needs-you', 'h', true]);

    // the user's click on the row's button moves it to Doing until its state kind changes, not until the chat's turn ends
    const sent = new Map([[mr(58), { at: 7, kind: 'conflict' }]]);
    const clicked = row({}, sent);
    assert.deepEqual([clicked.column, clicked.action, /^Sent to Claude/.test(clicked.next)], ['doing', null, true]);
    const moved = workItems([main], () => open({ branch: '2284-x', reviewers: ['Ann'] }), 10, new Map(), [], new Map(), () => null, sent)[0];
    assert.equal(moved.column, 'review', 'the conflict is gone: the click no longer holds it');
    assert.equal(sent.has(mr(58)), false, 'and is over: a later conflict shows its button again');
    sent.set(mr(58), { at: 7, kind: 'conflict' });
    const late = workItems([main], conflict, 7 + HOLD_MS, new Map(), [], new Map(), () => null, new Map(sent))[0];
    assert.deepEqual([late.column, late.action?.label], ['needs-you', 'Rebase'], 'after HOLD_MS the button is back');

    // a restart keeps the hold: saved, then loaded into a fresh map
    const dir = mkdtempSync(join(tmpdir(), 'hb-sent-'));
    await saveSent(dir, sent, 10);
    const loaded = new Map();
    loadSent(dir, loaded, 10);
    assert.deepEqual(loaded.get(mr(58)), { at: 7, kind: 'conflict' });
    loadSent(dir, (loaded.clear(), loaded), 7 + HOLD_MS);
    assert.equal(loaded.size, 0, 'an expired hold is not loaded');
}

console.log('ok items');

{
    const dir = mkdtempSync(join(tmpdir(), 'hb-store-'));
    const file = join(dir, 'items.json');
    const DAY = 864e5;
    const item = (url, prState, extra) => ({ pr: url, project: 'p', title: 't', sessionId: 's1', branch: 'b', prState, agentLinks: [{ id: 'a1', description: 'Impl !1', finished: 5 }], ...extra });

    // round trip: written once (mode 0600, no temp left), read back, throttled, and lastSeen alone is no change
    const st = loadStore(file);
    record(st, [item(mr(1), { state: 'open', title: 'One', issue: '9' }), item(mr(2), { state: 'merged' })], 1000);
    flush(st, 20_000);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.deepEqual(readdirSync(dir), ['items.json']);
    const back = loadStore(file);
    assert.deepEqual(back.data.p[mr(1)], { title: 'One', issue: '9', branch: 'b', sessionId: 's1', firstSeen: 1000, lastSeen: 1000, state: 'open', mergedAt: null, agents: [{ id: 'a1', description: 'Impl !1', finished: 5 }], gateHeads: null, forge: null, forgeAt: null, comments: null, commentsAt: null });
    assert.equal(back.data.p[mr(2)].mergedAt, 1000);
    // the forge's last answers are kept and seed the caches after a restart, as answered at their time
    record(back, [item(mr(1), { state: 'open', title: 'One', issue: '9' }, { forgeAnswers: { forge: { state: 'open', ready: true, sha: 'abc' }, forgeAt: 1500, comments: { count: 1 }, commentsAt: 1600 } })], 1500);
    const prsMap = new Map(), swrMap = new Map();
    seedForge(back, prsMap, swrMap);
    assert.deepEqual([prsMap.get(mr(1)), swrMap.get(`comments:${mr(1)}`)], [{ at: 1500, okAt: 1500, value: { state: 'open', ready: true, sha: 'abc' } }, { at: 1600, okAt: 1600, value: { count: 1 } }]);
    record(back, [item(mr(1), { state: 'open', title: 'One', issue: '9' })], 1800);
    back.dirty = false;
    record(back, [item(mr(1), { state: 'open', title: 'One', issue: '9' })], 2000);
    assert.equal(back.dirty, false);
    record(back, [item(mr(1), { state: 'merged' })], 3000);
    assert.equal(back.dirty, true);
    flush(back, 25_000); // within 10 s of nothing written yet by this store: writes
    back.dirty = true;
    const before = readFileSync(file, 'utf8');
    record(back, [item(mr(1), { state: 'merged' }, { branch: 'other' })], 26_000);
    flush(back, 26_000 + 5000);
    assert.equal(readFileSync(file, 'utf8'), before, 'throttled to one write per 10 s');

    // seeding: open ones, and merged ones only within the window
    assert.deepEqual(seeds(loadStore(file), 4000, 3 * DAY).map(s => [s.url, s.sessionId, s.agents.length]).sort(), [[mr(1), 's1', 1], [mr(2), 's1', 1]]);
    assert.deepEqual(seeds(loadStore(file), 4000 + 4 * DAY, 3 * DAY), []);

    // pruning: entries the forge hasn't confirmed for 30 days go, open ones too (an MR it can't read any more stays
    // seeded forever otherwise); an open one it still answers for stays
    const old = loadStore(file);
    record(old, [item(mr(3), { state: 'open' }), item(mr(5), { state: 'open' })], 1000);
    record(old, [item(mr(5), null), item(mr(3), { state: 'open' })], 1000 + 31 * DAY);
    assert.deepEqual(Object.keys(old.data.p), [mr(3)]);

    // two Homebase instances on one file keep each other's entries; a pruned one doesn't come back from disk
    rmSync(file);
    const a = loadStore(file), b = loadStore(file);
    record(a, [item(mr(6), { state: 'open' })], 50_000);
    flush(a, 50_000);
    record(b, [item(mr(7), { state: 'open' })], 60_000);
    flush(b, 60_000);
    assert.deepEqual(Object.keys(loadStore(file).data.p).sort(), [mr(6), mr(7)]);
    assert.deepEqual(readdirSync(dir).sort(), ['items.json']);
    record(b, [], 60_000 + 31 * DAY);
    b.writtenAt = 0;
    flush(b, 60_000 + 31 * DAY);
    assert.equal(loadStore(file).data.p, undefined);

    // corrupt file: starts empty and keeps a .bak
    writeFileSync(file, '{"p": ');
    const bad = loadStore(file);
    assert.deepEqual(bad.data, {});
    assert.equal(readFileSync(`${file}.bak`, 'utf8'), '{"p": ');
    rmSync(dir, { recursive: true });

    // a stored MR no transcript mentions any more still seeds its row, with its finished agent and its session
    const kept = workItems([{ id: 's1', project: 'p', updated: 1, prs: [], agents: [] }, { id: 's2', project: 'p', updated: 9, prs: [], agents: [] }], () => open(), 0, new Map(),
        [{ url: mr(8), project: 'p', sessionId: 's1', agents: [{ id: 'gone', description: 'Impl !8', finished: 7 }] }]);
    assert.deepEqual(kept.map(i => [i.key, i.sessionId, i.agentStatus, i.updated]), [[mr(8), 's1', 'done', 7]]);
}
console.log('ok store');

assert.deepEqual(tmuxArgs(['send-keys', '-t', 'cc-1', 'Escape'], undefined), ['send-keys', '-t', 'cc-1', 'Escape']);
assert.deepEqual(tmuxArgs(['has-session'], 'hbtest'), ['-L', 'hbtest', 'has-session']);
console.log('ok tmux socket');

assert.equal(repoName('github-personal:lommerusk113/homebase.git\n'), 'homebase');
assert.equal(repoName('git@gitlab.com:tritt/accounting/pracsys.git'), 'pracsys');
assert.equal(repoName('https://github.com/contaas/portal-frontend'), 'portal-frontend');
console.log('ok repo name');
const act = (prState, agent, url = mr(4)) => actOf(url, prState, agent, 'T');
assert.deepEqual(act(open({ ready: true, reviewers: ['Ann'] }), null), { label: 'Merge', kind: 'merge', message: "Merge !4 on GitLab: rebase it if it is behind, wait for the pipeline, then merge it in its turn, without asking again. This can't be undone." });
assert.equal(act(open({ ready: true }), null, 'https://github.com/o/r/pull/9').message.slice(0, 63), 'Run review-gate on #9 (https://github.com/o/r/pull/9). If the v');
// Rebase (conflict), Fix pipeline and Fix & reply start a helper (server/actions.mjs) instead of typing into the chat
assert.deepEqual((a => [a.label, a.kind, a.helper])(act(open({ changes: true, reviewers: ['Ann'] }), null)), ['Fix & reply', 'helper', 'changes']);
// one precedence with nextStep: a stopped agent wins over the MR's own ask, but not over a merged MR; a running pipeline asks nothing
assert.deepEqual([open({ changes: true }), open({ ready: true })].map(p => act(p, { status: 'stopped' }).label), ['Continue', 'Continue']);
assert.equal(nextOf(open({ ready: true }), { status: 'stopped' }), 'Helper stopped — Continue resumes it');
assert.equal(act({ state: 'merged' }, { status: 'stopped' }), null);
assert.equal(act(open({ ci: 'running' }), null), null);
assert.deepEqual((a => [a.label, a.kind, a.helper])(act(open({ ci: 'failing', reviewers: ['Ann'] }), null)), ['Fix pipeline', 'helper', 'failing']);
assert.deepEqual(act(open(), { status: 'done' }), { label: 'Request review', message: `Assign a reviewer to !4 (${mr(4)}) — suggest who.` });
assert.equal(act(open(), null, 'https://github.com/o/r/pull/9').message, 'Assign a reviewer to #9 (https://github.com/o/r/pull/9) — suggest who.');
assert.deepEqual(actOf(null, null, { status: 'stopped' }, 'Implement #9'), { label: 'Continue', message: "The subagent 'Implement #9' stopped — check why and continue it." });
assert.equal(actOf(null, null, { status: 'running' }, 'x'), null); // doing
assert.equal(act(open({ ready: true }), { status: 'running' }), null); // doing
assert.equal(act(open({ reviewers: ['Ann'] }), null), null); // waiting on review
assert.equal(act({ state: 'merged' }, null), null);
assert.equal(act(open({ draft: true }), null)?.label, 'Mark ready', 'a draft in Needs you has its button');
assert.equal(act(open({ draft: true, ci: 'running' }), null), null);
assert.equal(act(null, null), null); // state unknown

// shapes as in real transcripts: Skill tool_use { skill, args }, the skill's report as later assistant text
const said = (ts, ...content) => ({ type: 'assistant', timestamp: ts, message: { content } });
const skill = (name, args) => ({ type: 'tool_use', id: 'toolu_01', name: 'Skill', input: { skill: name, args } });
const txt = text => ({ type: 'text', text });
const gateTail = [
    said('2026-11-13T10:00:00Z', txt('**ready** to go, I think')), // before any gate: ignored
    said('2026-11-13T10:01:00Z', skill('review-gate', `!4 ${mr(4)}`)),
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_01', content: 'Launching skill: review-gate' }] } },
    said('2026-11-13T10:02:00Z', txt('Running code-review and threat-review as subagents.')),
    said('2026-11-13T10:03:00Z', txt('The diff is **ready** for the reviewers.')), // a bold ready while the gate runs is no verdict
    said('2026-11-13T10:09:00Z', txt('**Verdict: fix first** — adds the gate badge\n\n| # | Sev |\n\n**TLDR:** **Fix first**: one HIGH on !4, fix the null check.')),
    said('2026-11-13T11:00:00Z', skill('review-gate', 'branch kjn-gate at commit abc1234')),
    said('2026-11-13T11:05:00Z', txt('Verdict: **ready** — clean.\nTLDR: **ready**, open it.'))
];
const runs = gateRuns(gateTail);
assert.deepEqual(runs.map(r => [r.verdict, r.at, r.tldr, r.commit]), [
    ['fix first', Date.parse('2026-11-13T10:09:00Z'), '**Fix first**: one HIGH on !4, fix the null check.', null],
    ['ready', Date.parse('2026-11-13T11:05:00Z'), '**ready**, open it.', 'abc1234']
]);
assert.deepEqual(gateRuns([said('t', skill('code-review', '!4')), said('t', txt('**Verdict: ready**'))]), []); // other skills don't arm
// real phrasings of the verdict
assert.deepEqual(['the verdict is **fix first**, so', 'Verdict was **ready**, with', 'review-gate is **ready**. Merge', '**Review gate verdict: ready.**']
    .map(t => gateRuns([said('t', skill('review-gate', '!4')), said('t', txt(t))])[0]?.verdict), ['fix first', 'ready', 'ready', 'ready']);
// a subagent briefed with review-gate reports through its handback
const handback = said('2026-11-13T12:00:00Z', { type: 'tool_use', name: 'SubagentHandback', input: { message: '**Verdict: ready** — fine\n\n**TLDR:** **ready** for review, open !7.' } });
assert.equal(gateRuns([handback], 'Run review-gate on the branch').at(0).verdict, 'ready');
assert.deepEqual(gateRuns([handback], 'Implement the badge'), []);
// a batch gate over several MRs: each MR gets the verdict its own line names, none when its verdict can't be told apart
{
    const batch = gateRuns([said('2026-11-13T13:00:00Z', { type: 'tool_use', name: 'SubagentHandback', input: { message: '!101 verdict: ready at commit abc1234\n!102 verdict: fix first\n!103 and !104 verdict: fix first\n\nTLDR: one ready.' } })],
        'Review-gate supplier MRs batch A\nRun review-gate on !101, !102, !103 and !104, one after the other.');
    assert.deepEqual([101, 102, 103, 104].map(n => toGate(gateFor(batch, mr(n), null), null)?.verdict), ['ready', 'fix first', undefined, undefined]);
    assert.deepEqual([gateFor(batch, mr(101), null).commit, gateFor(batch, mr(102), null).commit], ['abc1234', null]);
    // verdicts reported one message at a time keep counting
    const later = gateRuns([said('t1', skill('review-gate', '!5 and !6')), said('t2', txt('!5 verdict: **ready**')), said('t3', txt('!6 — Verdict: fix first'))]);
    assert.deepEqual([5, 6].map(n => gateFor(later, mr(n), null)?.verdict), ['ready', 'fix first']);
}
// association: URL, !N (not !40 or a path), branch
assert.equal(gateFor(runs, mr(4), 'x'), runs[0]);
assert.equal(gateFor(runs, mr(9), 'kjn-gate'), runs[1]);
assert.equal(gateFor(runs, mr(40), 'other'), null);
assert.equal(gateFor([{ text: 'see #9', at: 1 }], 'https://github.com/o/r/pull/9', null).at, 1);
// staleness: commit from the report, else the head first seen with the run
assert.equal(toGate(runs[1], 'abc1234ffff').stale, false);
assert.equal(toGate(runs[1], 'def5678ffff').stale, true);
const heads = new Map();
assert.equal(toGate(runs[0], 'aaa111', heads).stale, false);
assert.deepEqual(toGate(runs[0], 'bbb222', heads), { verdict: 'fix first', at: runs[0].at, tldr: runs[0].tldr, commit: null, stale: true });
assert.equal(toGate(null, 'x'), null);
const gated = workItems([{ id: 's', project: 'p', prs: [{ url: mr(4), at: 1 }], gates: runs, agents: [] }], () => open({ ready: true, sha: 'abc' }), 0, new Map());
assert.equal(gated[0].gate.verdict, 'fix first');
// the gate's fix first doesn't hold back a mergeable MR: Merge, the verdict stays the badge
const warned = workItems([{ id: 's', project: 'p', prs: [{ url: mr(4), at: 1 }], gates: runs, agents: [] }], () => open({ ready: true, ci: 'success', sha: 'abc' }), 0, new Map())[0];
assert.deepEqual([warned.column, warned.gate.verdict, warned.action.label], ['ready', 'fix first', 'Merge']);
// open threads don't hold back an MR GitLab calls mergeable: Merge, with the threads counted in the text
const passed = [{ ...runs[1], verdict: 'ready', commit: 'abc1234' }];
const withGate = pr => workItems([{ id: 's', project: 'p', prs: [{ url: mr(4), at: 1 }], gates: passed, agents: [] }], () => open({ ready: true, sha: 'abc1234ff', branch: 'kjn-gate', ...pr }), 0, new Map())[0];
assert.deepEqual([withGate({ replied: 3 }).next, withGate({ replied: 3 }).action?.label, withGate({ replied: 3 }).column], ['Approved — merge it · 3 open threads', 'Merge', 'ready']);
assert.deepEqual([withGate({}).column, withGate({}).action.label], ['ready', 'Merge']);
assert.deepEqual([withGate({ replied: 3, approved: true, approvedBy: ['Børre'] }).next, withGate({ replied: 3, approved: true }).action.label], ['Approved by Børre — merge it · 3 open threads', 'Merge']);
console.log('ok review gate');
assert.equal(items[1].action.label, 'Review'); // waiting on review: the reviewer chat's button (review-chat.mjs)
console.log('ok actions');

assert.equal(sameRepo('https://gitlab.com/tritt/accounting/pracsys/-/merge_requests/1590', 'pracsys'), true);
assert.equal(sameRepo('https://gitlab.com/tritt/accounting/pracsys/-/merge_requests/1590', 'homebase'), false);
assert.equal(sameRepo('https://github.com/lommerusk113/homebase/pull/3', 'homebase'), true);
console.log('ok same repo');

// a dismissed row without an MR stays away, on disk too, until its helper moves again; an MR's row is never dismissed
{
    const { loadDismissed, dismiss } = await import('../../server/dismissed.mjs');
    const dir = join(mkdtempSync(join(tmpdir(), 'hb-dismissed-')), 'homebase');
    const rows = (a, prs = []) => workItems([{ id: 's', project: 'p', prs, agents: [a] }], () => open(), 2000, new Map()).map(i => i.key);
    const stopped = agent('helper-1', 1000, { status: 'stopped', helperSession: 'h1' });
    assert.deepEqual(rows(stopped), ['helper-1']);

    for (const key of [mr(5), '../x', '', null, 'a b', 'x'.repeat(129)]) {
        await assert.rejects(dismiss(dir, key), e => e.status === 400, String(key));
    }
    assert.deepEqual(rows(stopped), ['helper-1'], 'a refused key dismisses nothing');

    await dismiss(dir, 'helper-1', 1500);
    assert.deepEqual(rows(stopped), [], 'gone');
    assert.deepEqual(rows(agent('other', 1000, { status: 'stopped', helperSession: 'h2' })), ['other'], 'only that row');
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'dismissed.json'), 'utf8')), [['helper-1', 1500]]);
    loadDismissed(join(dir, 'none'));
    assert.deepEqual(rows(stopped), ['helper-1'], 'nothing saved there');
    loadDismissed(dir);
    assert.deepEqual(rows(stopped), [], 'another server start reads it back');

    // a new message resumed it: back while it runs, and it stays once it stops again
    assert.deepEqual(rows({ ...stopped, status: 'running', updated: 1600 }), ['helper-1']);
    assert.deepEqual(rows({ ...stopped, updated: 1600 }), ['helper-1']);
    await dismiss(dir, 'helper-1', 1700);
    assert.deepEqual(rows({ ...stopped, updated: 1600 }), [], 'dismissed again');
    assert.deepEqual(rows({ ...stopped, updated: 1800 }), ['helper-1'], 'moved since, without being seen running');

    // a row with an MR is keyed by its URL, which is refused above; an agent id dismissed earlier doesn't hide its later MR row
    await dismiss(dir, 'helper-1', 9999);
    assert.deepEqual(rows({ ...stopped, prs: [mr(5)] }, [{ url: mr(5), at: 1 }]), [mr(5)]);

    writeFileSync(join(dir, 'dismissed.json'), '[["helper-1", 99');
    loadDismissed(dir);
    assert.deepEqual(rows(stopped), ['helper-1'], 'nothing kept from a broken file');
    for (let n = 0; n < 501; n++) {
        await dismiss(dir, `h${n}`, n);
    }
    const saved = JSON.parse(readFileSync(join(dir, 'dismissed.json'), 'utf8'));
    assert.deepEqual([saved.length, saved[0], saved.at(-1)], [500, ['h1', 1], ['h500', 500]], 'the oldest goes first');
    loadDismissed(join(dir, 'none'));
    console.log('ok dismissed rows');
}

// the gate's head survives a restart: gate passed on A, MR head now B -> stale, and with nothing stored it is stale too, never passed
{
    const { gateHeadsOf, loadStore: load } = await import('../../server/store.mjs');
    const dir = mkdtempSync(join(tmpdir(), 'hb-gate-'));
    const file = join(dir, 'items.json');
    const run = runs[0];
    const st = load(file);
    const heads = new Map();
    const it = { pr: 'https://github.com/o/gate/pull/1', project: 'gate' };
    assert.equal(toGate(run, 'aaa111', heads).stale, false);
    record(st, [{ ...it, prState: { state: 'open' }, gateHead: [...heads][0] }]);
    flush(st);
    const reloaded = gateHeadsOf(load(file));
    assert.equal(toGate(run, 'bbb222', reloaded, Date.now()).stale, true);
    assert.equal(toGate(run, 'aaa111', reloaded, Date.now()).stale, false);
    assert.equal(toGate(run, 'bbb222', new Map(), Date.now()).stale, true);
    rmSync(dir, { recursive: true });
}

// the guard: a test run (HOMEBASE_DIR under the temp dir) may not start the real claude; a fake claude or a real dir passes
{
    const { refuseRealClaude, claudeLine } = await import('../../server/tmux.mjs');
    const { tmpdir } = await import('node:os');
    const launch = ['new-session', '-d', '-s', 'cc-x', 'zsh', '-lic', 'claude --resume x'];
    assert.throws(() => refuseRealClaude(launch, { dir: `${tmpdir()}/hb`, bin: undefined }), /refusing to start the real claude/);
    refuseRealClaude(launch, { dir: `${tmpdir()}/hb`, bin: '/fake' });
    refuseRealClaude(launch, { dir: '/home/me/.homebase', bin: undefined });
    refuseRealClaude(['send-keys', '-t', 'cc-x', 'claude'], { dir: `${tmpdir()}/hb`, bin: undefined });
    process.env.HOMEBASE_CLAUDE_BIN = '/my fake/claude';
    assert.match(claudeLine('', '/none', { saver: false, checks: '', mcp: false }), / '\/my fake\/claude'$/);
    delete process.env.HOMEBASE_CLAUDE_BIN;
}
{
    // a main chat (checked out on another issue's worktree) asks about !1856, whose row has a helper that does not ask: the row needs you
    const helper = agent('h', 1, { description: 'Rebase MR 1856', helperSession: 'h' });
    const chat = (asks, extra) => ({ id: 'm', project: 'p', branch: '2263-dimension-links-only', status: 'waiting', asking: true, question: asks, asks, waits: { kind: 'question', question: asks, options: null }, prs: [{ url: mr(1856), at: 1 }, { url: mr(1849), at: 1 }], agents: [helper], ...extra, state: { status: extra?.status ?? 'waiting' } });
    const rows = (s, state = 'open') => workItems([s], () => open({ state, issue: '2283', branch: '2283-supplier-change' }), 0, new Map());
    const row = (s, n = 1856, state) => rows(s, state).find(x => x.pr === mr(n));
    const asked = row(chat('MR !1856 (#2283, …) passed the gate. Force-push 2283-supplier-change → origin (6 commits)?'));
    assert.equal(asked.column, 'needs-you');
    assert.equal(asked.askedBy, 'm');
    assert.match(asked.next, /^Asks: MR !1856/);
    // only the question's lead MR: "!1856 … like !1849" moves !1856, never both
    const two = chat('Force-push !1856 the way !1849 was?');
    assert.deepEqual([row(two).askedBy, row(two, 1849).askedBy], ['m', null]);
    // an idle reply that needs you moves the row only by its question, never by MRs its TLDR lists
    assert.equal(row(chat(null, { asking: false, question: null, needsYou: true, status: 'idle', needsText: 'Merged !1856; pick a name?', waits: { kind: 'reply', question: 'Merged !1856; pick a name?', options: null } })).askedBy, null);
    // a merged MR stays Done, and a chat that only works (not waiting) moves nothing
    assert.equal(row(chat('Delete !1856\'s branch?'), 1856, 'merged').column, 'done');
    assert.equal(row(chat('!1856?', { asking: false, status: 'working', waits: null })).askedBy, null);
    console.log('ok asked rows');
}

// a pinned row shows in the picked group until its computed state changes, then the pin is gone; auto drops it; pins.json keeps it
{
    const { loadPins, pin } = await import('../../server/pins.mjs');
    const dir = join(mkdtempSync(join(tmpdir(), 'hb-pins-')), 'homebase');
    const rows = a => workItems([{ id: 's', project: 'p', prs: [], agents: [a] }], () => open(), 2000, new Map());
    const stopped = agent('helper-1', 1000, { status: 'stopped', helperSession: 'h1' });
    const [row] = rows(stopped);
    assert.equal(row.column, 'needs-you');
    assert.ok(row.fp && !row.pinned);

    for (const [key, column, fp] of [['', 'doing', 'x'], ['helper-1', 'nowhere', 'x'], ['helper-1', 'doing', ''], [null, 'auto', null]]) {
        await assert.rejects(pin(dir, key, column, fp), e => e.status === 400, `${key} ${column}`);
    }
    await pin(dir, row.key, 'review', row.fp);
    const [held] = rows(stopped);
    assert.deepEqual([held.column, held.pinned, held.autoColumn], ['review', true, 'needs-you']);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'pins.json'), 'utf8')), [['helper-1', { column: 'review', fp: row.fp }]]);
    loadPins(join(dir, 'none'));
    assert.equal(rows(stopped)[0].column, 'needs-you', 'nothing saved there');
    loadPins(dir);
    assert.equal(rows(stopped)[0].column, 'review', 'another server start reads it back');

    assert.equal(rows({ ...stopped, updated: 1500 })[0].column, 'needs-you', 'the helper moved: the pin clears itself');
    assert.equal(rows(stopped)[0].column, 'needs-you', 'and stays cleared');

    await pin(dir, row.key, 'ready', row.fp);
    await pin(dir, row.key, 'auto', null);
    assert.equal(rows(stopped)[0].column, 'needs-you', 'auto removes the pin');
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'pins.json'), 'utf8')), []);

    // a running helper's own activity doesn't clear the pin; the end of its run does
    const running = agent('helper-2', 1000, { status: 'running' });
    const [r1] = rows(running);
    await pin(dir, r1.key, 'review', r1.fp);
    assert.equal(rows({ ...running, updated: 1900 })[0].column, 'review');
    assert.equal(rows({ ...running, status: 'done', updated: 1900 })[0].column, 'finished');
    loadPins(join(dir, 'none'));
    console.log('ok pinned rows');
}

// what waits on you is the server's s.waits (server/liveness.mjs; a closed helper never waits), not the raw asking/needsYou
{
    const { waitsOnYou } = await import('../../web/src/lib/waiting.ts');
    assert.equal(waitsOnYou({ needsYou: true, status: 'idle', waits: { kind: 'reply', question: 'Ship?', options: null } }), true);
    assert.equal(waitsOnYou({ needsYou: true, status: 'idle', waits: null }), false);
}
{
    const { heldLocally } = await import('../../server/items.mjs');
    const ps = open({ blocked: 'conflict', sha: 'aaa' });
    const helper = sha => [{ helperSession: 'h1', status: 'done', sha }];
    const row = agents => heldLocally(rowOf(ps, agents[0] ?? null, { pr: 'https://gitlab.com/g/p/-/merge_requests/7' }), agents, ps);
    assert.equal(row([]).next.startsWith('Rebased locally'), false, 'no helper: the Rebase button stays');
    assert.ok(row([]).action);
    const held = row(helper('bbb'));
    assert.equal(held.next, 'Rebased locally — waiting to push', 'a helper on another commit holds the rebase');
    assert.equal(held.action, null, 'no Rebase button');
    assert.equal(held.column, 'needs-you');
    assert.ok(row(helper('aaa')).action, 'a helper on the MR head (pushed) changes nothing');
    assert.ok(row([{ status: 'done', sha: 'bbb' }]).action, 'a subagent is no helper worktree');
}
console.log('items held-locally ok');

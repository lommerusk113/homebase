// Work helpers in their own tmux (server/helpers.mjs) and the CLI that drives them (bin/homebase.mjs), with fake tmux and git.
process.env.HOMEBASE_HELPER_DRIVER = 'tmux'; // this test covers the tmux driver; tests/unit/stream.mjs covers the stream one
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, statSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { autoReopen, loadHelpers, startHelper, closeHelper, parentOf, parentTmux, findHelper, helperView, writeToken, nestHelpers, reapDecisions, reapHelpers, readHelper, reopenHelper, isHidden, pruneHelpers, PER_PARENT, TOTAL, START_MS } from '../../server/helpers.mjs';
import { loadIdleClosed } from '../../server/idle.mjs';
import { helpers, HELPER_RULE, tmuxSession } from '../../server/tmux.mjs';
import { callerTmux, parseArgs, readOut, wait, sendTo, api } from '../../bin/homebase.mjs';
import { createServer } from 'node:http';
import { now } from './helpers.mjs';
import { workItems } from '../../server/items.mjs';
import { send } from '../../server/control.mjs';
import { inMilestone } from '../../web/src/lib/milestone.ts';

const uuid = n => `${String(n).padStart(8, '0')}-2222-4333-8444-555555555555`;
const P = uuid(90), Q = uuid(91);
const parent = { id: P, cwd: '/x/alpha', project: 'alpha', tmux: 'cc-00000090' };
const fakes = () => {
    const tmuxCalls = [], gitCalls = [];
    let n = 0;
    return {
        tmuxCalls, gitCalls,
        opts: {
            tm: async args => { tmuxCalls.push(args); },
            git: async args => {
                gitCalls.push(args);
                if (args.includes('--git-common-dir')) {
                    const cwd = args[1];
                    if (cwd === '/nogit') {
                        throw Object.assign(new Error('not a git repository'), { stderr: 'fatal: not a git repository' });
                    }
                    return { stdout: cwd.startsWith('/x/beta') ? '/x/beta/.git\n' : '/x/alpha/.git\n' };
                }
                return { stdout: args.includes('HEAD') ? 'abc123\n' : '' };
            },
            now, newId: () => uuid(++n), trust: async () => false, hex: () => 'beef'
        }
    };
};

// start: worktree from the parent's HEAD, own tmux, rule and model on the line, brief last after --
{
    const dir = mkdtempSync(join(tmpdir(), 'hb-help-'));
    helpers.clear();
    const { tmuxCalls, gitCalls, opts } = fakes();
    const h = await startHelper(dir, parent, { brief: 'Do the thing', title: 'Add paste labels' }, opts);
    assert.deepEqual(gitCalls.at(-1), ['-C', '/x/alpha', 'worktree', 'add', '-b', 'helper/add-paste-labels-beef', '/x/alpha/.claude/worktrees/add-paste-labels-beef', 'abc123']);
    assert.deepEqual(tmuxCalls[0].slice(0, 6), ['new-session', '-d', '-s', 'cc-00000001', '-c', '/x/alpha/.claude/worktrees/add-paste-labels-beef']);
    const line = tmuxCalls[0].at(-1);
    assert.ok(line.includes(HELPER_RULE), 'helper rule appended');
    assert.ok(line.endsWith(`--model 'sonnet' -n 'Add paste labels' --session-id ${uuid(1)} -- 'Do the thing'`), line);
    assert.deepEqual([h.parent, h.branch, h.base, h.slug, h.closedAt], [P, 'helper/add-paste-labels-beef', 'abc123', 'add-paste-labels-beef', null]);
    // a resume keeps the rule and the model
    const resume = tmuxSession(h.id, h.cwd).at(-1);
    assert.ok(resume.includes(HELPER_RULE) && resume.includes(`--model 'sonnet' --resume ${h.id}`), resume);
    assert.ok(!tmuxSession(P, '/x').at(-1).includes(HELPER_RULE), 'a plain chat gets no helper rule');
    // no worktree: the parent's cwd, no git; given model, base and branch are used
    await startHelper(dir, parent, { brief: 'Look', title: 'Read only', worktree: false, model: 'haiku' }, opts);
    assert.equal(gitCalls.length, 4);
    assert.equal(tmuxCalls[1][5], '/x/alpha');
    await startHelper(dir, parent, { brief: 'x', title: 'T', base: 'origin/main', branch: 'feat/x' }, opts);
    assert.deepEqual(gitCalls.at(-1).slice(-3), ['feat/x', '/x/alpha/.claude/worktrees/t-beef', 'origin/main']);
    // bad input never reaches git or tmux
    for (const bad of [{ brief: '', title: 'T' }, { brief: 'x', title: '' }, { brief: 'x', title: 'a\nb' }, { brief: 'x', title: 'T', branch: '--force' }, { brief: 'x', title: 'T', model: 'a b' }]) {
        await assert.rejects(startHelper(dir, parent, bad, opts), { status: 400 });
    }
    assert.equal(tmuxCalls.length, 3);
    // saved: survives a restart
    helpers.clear();
    loadHelpers(dir);
    assert.equal(helpers.size, 3);
    assert.equal(findHelper('00000001').id, uuid(1));
    assert.equal(findHelper('add-paste-labels-beef').id, uuid(1));
    assert.throws(() => findHelper('nope'), { status: 404 });
}

// start from inside a linked worktree: main checkout
{
    const dir = mkdtempSync(join(tmpdir(), 'hb-help-'));
    helpers.clear();
    const { tmuxCalls, gitCalls, opts } = fakes();
    // a parent that cd'd into a linked worktree: the helper's cwd and the new worktree come from the main checkout, the base from the parent chat's own HEAD
    const stray = { ...parent, cwd: '/x/alpha/.claude/worktrees/2263-dimension-links-only' };
    const plain = await startHelper(dir, stray, { brief: 'Look', title: 'From stray', worktree: false }, opts);
    assert.equal(plain.cwd, '/x/alpha');
    assert.equal(tmuxCalls.at(-1)[5], '/x/alpha');
    await startHelper(dir, stray, { brief: 'x', title: 'Stray tree' }, opts);
    assert.deepEqual(gitCalls.at(-1), ['-C', '/x/alpha', 'worktree', 'add', '-b', 'helper/stray-tree-beef', '/x/alpha/.claude/worktrees/stray-tree-beef', 'abc123']);
    assert.ok(gitCalls.some(c => c[1] === stray.cwd && c.includes('HEAD')), 'HEAD read in the parent chat\'s folder');
    // outside git: the parent's cwd as before
    const nogit = await startHelper(dir, { ...parent, cwd: '/nogit' }, { brief: 'x', title: 'No git', worktree: false }, opts);
    assert.equal(nogit.cwd, '/nogit');
}
console.log('ok helper start');

// limits: 4 running per parent, 8 in all; a closed one frees its place
{
    const dir = mkdtempSync(join(tmpdir(), 'hb-help-'));
    helpers.clear();
    const { tmuxCalls, opts } = fakes();
    for (let i = 0; i < PER_PARENT; i++) {
        await startHelper(dir, parent, { brief: 'x', title: `t${i}`, worktree: false }, opts);
    }
    const err = await startHelper(dir, parent, { brief: 'x', title: 'one more', worktree: false }, opts).catch(e => e);
    assert.equal(err.status, 429);
    assert.equal(err.body.running.length, PER_PARENT);
    await closeHelper(dir, uuid(1), {}, opts);
    await startHelper(dir, parent, { brief: 'x', title: 'after close', worktree: false }, opts);
    for (let i = 0; i < TOTAL - PER_PARENT; i++) {
        await startHelper(dir, { ...parent, id: Q, tmux: 'cc-00000091' }, { brief: 'x', title: `q${i}`, worktree: false }, opts);
    }
    await assert.rejects(startHelper(dir, { ...parent, id: uuid(92), tmux: 'cc-00000092' }, { brief: 'x', title: 'ninth', worktree: false }, opts), { status: 429 });
    // concurrent starts can't both pass the limit
    helpers.clear();
    const results = await Promise.allSettled(Array.from({ length: PER_PARENT + 2 }, (_, i) => startHelper(dir, parent, { brief: 'x', title: `c${i}`, worktree: false }, opts)));
    assert.equal(results.filter(r => r.status === 'fulfilled').length, PER_PARENT);
    assert.ok(tmuxCalls.length > 0);
}
console.log('ok helper limits');

// parent lookup: the caller's tmux names a Homebase chat that is no helper
{
    helpers.clear();
    const list = [parent, { id: uuid(1), tmux: 'cc-00000001' }];
    assert.equal(parentOf(list, 'cc-00000090').id, P);
    assert.throws(() => parentOf(list, 'main'), { status: 403 });
    assert.throws(() => parentOf(list, null), { status: 403 });
    helpers.set(uuid(1), { id: uuid(1), parent: P });
    assert.throws(() => parentOf(list, 'cc-00000001'), /helper does not start helpers/);
    // the CLI's side: the session of $TMUX_PANE, nothing outside tmux
    const calls = [];
    assert.equal(callerTmux({ TMUX_PANE: '%3' }, (cmd, args) => { calls.push([cmd, ...args]); return 'cc-00000090\n'; }), 'cc-00000090');
    assert.deepEqual(calls[0], ['tmux', 'display', '-p', '-t', '%3', '#{session_name}']);
    assert.equal(callerTmux({}, () => assert.fail('no tmux call')), null);
    assert.equal(callerTmux({ TMUX_PANE: '%3' }, () => { throw new Error('no server'); }), null);
    assert.deepEqual(parseArgs(['--title', 'A b', '--wait', 'x', '--model', 'opus']), { flags: { title: 'A b', wait: true, model: 'opus' }, words: ['x'] });
    assert.deepEqual(parseArgs(['--mr', '!58', 'Running', 'tests']), { flags: { mr: '!58' }, words: ['Running', 'tests'] });
    {
        // homebase status: kept in reports.json, read back at start; done forgets it; an unknown phase is a 400
        const { reports, report, loadReports } = await import('../../server/reports.mjs');
        const dir = mkdtempSync(join(tmpdir(), 'hb-rep-'));
        await report(dir, 's1', { phase: 'doing', mr: '!58', text: ' Running tests ' }, 5, { gitlab: true, web: 'https://gitlab.com/g/p' });
        loadReports(dir);
        assert.deepEqual(reports.get('s1'), { phase: 'doing', mr: 'https://gitlab.com/g/p/-/merge_requests/58', text: 'Running tests', at: 5 });
        await assert.rejects(report(dir, 's1', { phase: 'working' }), { status: 400 });
        await report(dir, 's1', { phase: 'done' });
        loadReports(dir);
        assert.equal(reports.has('s1'), false);
        rmSync(dir, { recursive: true });
    }
}
console.log('ok helper parent');

// close: only =cc-<id8>, worktree without --force, branch only via -d; a dirty worktree is kept and flagged
{
    const dir = mkdtempSync(join(tmpdir(), 'hb-help-'));
    helpers.clear();
    const { tmuxCalls, gitCalls, opts } = fakes();
    const h = await startHelper(dir, parent, { brief: 'x', title: 'Fix it' }, opts);
    tmuxCalls.length = gitCalls.length = 0;
    assert.deepEqual(await closeHelper(dir, h.id, {}, { ...opts, now: now + 5 }), { id: h.id, worktree: 'removed', branch: 'deleted' });
    assert.equal(findHelper(h.id).closedReason, 'closed on request');
    assert.deepEqual(tmuxCalls, [['kill-session', '-t', '=cc-00000001']]);
    assert.deepEqual(gitCalls, [['-C', '/x/alpha', 'rev-list', '--count', 'abc123..helper/fix-it-beef'], ['-C', '/x/alpha', 'worktree', 'remove', h.cwd], ['-C', '/x/alpha', 'branch', '-D', 'helper/fix-it-beef']]);
    assert.equal(helpers.get(h.id).closedAt, now + 5);
    const h2 = await startHelper(dir, parent, { brief: 'x', title: 'Dirty' }, opts);
    const git = async args => {
        if (args.includes('--count')) {
            return { stdout: '0\n' };
        }
        throw Object.assign(new Error('failed'), { stderr: 'fatal: contains modified or untracked files\n' });
    };
    const out = await closeHelper(dir, h2.id, {}, { ...opts, git, tm: async () => { throw new Error('no session'); } });
    assert.deepEqual(out, { id: h2.id, worktree: 'kept: fatal: contains modified or untracked files', branch: 'kept' });
    assert.ok(helpers.get(h2.id).closedAt && helpers.get(h2.id).kept);
    await assert.rejects(closeHelper(dir, 'cc-unknown', {}, opts), { status: 404 });
    // a failed tmux start takes back its fresh worktree and branch
    gitCalls.length = 0;
    await assert.rejects(startHelper(dir, parent, { brief: 'x', title: 'Boom' }, { ...opts, tm: async () => { throw new Error('tmux down'); } }), /tmux down/);
    assert.deepEqual(gitCalls.slice(-2).map(a => a.slice(2, 4)), [['worktree', 'remove'], ['branch', '-d']]);
}
console.log('ok helper close');

// what read/list/wait see
{
    helpers.clear();
    const h = { id: uuid(1), parent: P, title: 'T', at: now, closedAt: null, branch: 'helper/t' };
    const live = new Set(['cc-00000001']);
    const sess = extra => [{ id: uuid(1), status: 'idle', asking: false, needsYou: false, lastReply: 'Done.\nTLDR: all green', ...extra }];
    assert.deepEqual([helperView(h, [], live).status, helperView(h, [], live).done], ['starting', false]);
    assert.deepEqual([helperView(h, sess({ status: 'working' }), live).status, helperView(h, sess({ status: 'working' }), live).done], ['working', false]);
    assert.equal(helperView(h, sess({ status: 'waiting', asking: true }), live).done, false, 'asking: keep waiting');
    assert.equal(helperView(h, sess({ needsYou: true }), live).done, false, 'waits on the user: keep waiting');
    assert.deepEqual([helperView(h, sess(), live).done, helperView(h, sess(), live).tldr], [true, 'all green']);
    assert.equal(helperView(h, sess({ status: 'working' }), new Set()).status, 'exited');
    // just started: the live-tmux cache may not have its tmux yet, which is not an exit
    assert.deepEqual([helperView(h, [], new Set(), now + 2000).status, helperView(h, [], new Set(), now + 2000).done], ['starting', false]);
    assert.equal(helperView(h, [], new Set(), now + START_MS).status, 'exited');
    assert.equal(helperView({ ...h, closedAt: now }, sess(), live).status, 'closed');
    const v = helperView(h, sess(), live);
    assert.equal(readOut(v), '00000001  T  [idle]  helper/t\nTLDR: all green');
    assert.ok(readOut(v, true).endsWith('Done.\nTLDR: all green'));
assert.equal(readOut({ ...v, status: 'asking', question: 'Which?' }), '00000001  T  [asking]  helper/t\nT needs you: step into its row\nTLDR: all green', 'an asking helper says who needs you, not the question');
    // the token file is owner-only
    const dir = mkdtempSync(join(tmpdir(), 'hb-help-'));
    writeToken(dir, 'secret');
    assert.equal(readFileSync(join(dir, 'token'), 'utf8'), 'secret');
    assert.equal(statSync(join(dir, 'token')).mode & 0o777, 0o600);
    helpers.clear();
}
console.log('ok helper view');

// wait: polls until one helper's turn ended, keeps going while it works or asks, prints what ended
{
    const states = { a: ['working', 'working', 'asking'], b: ['working', 'working', 'idle'] };
    let polls = 0;
    const printed = [];
    const get = async id => {
        const status = states[id][Math.min(polls, 2)];
        return { id: `${id}0000000`, title: id, status, done: status === 'idle', tldr: 'ok' };
    };
    const done = await wait(['a', 'b'], {}, { every: 1, get: async id => { const h = await get(id); if (id === 'b') { polls++; } return h; }, print: t => printed.push(t) });
    assert.deepEqual(done.map(h => h.title), ['b']);
    assert.equal(polls, 3, 'kept polling while working');
    assert.deepEqual(printed, ['b0000000  b  [idle]\nTLDR: ok']);
}
// wait: an idle helper whose sent prompt hasn't started a turn yet is not finished; it is once seen working, or once a reply
// newer than the wait shows up; a closed one returns at once
{
    const run = async (seq, t0 = 1000) => {
        let i = 0;
        const done = await wait(['h'], {}, { every: 1, now: () => t0, print: () => {}, get: async () => {
            const [status, replyAt = 500] = seq[Math.min(i++, seq.length - 1)];
            return { id: 'h0000000', title: 'h', status, replyAt, done: ['idle', 'waiting', 'closed', 'exited'].includes(status) };
        } });
        return [done[0].status, i];
    };
    assert.deepEqual(await run([['idle'], ['idle'], ['starting'], ['working'], ['idle']]), ['idle', 5], 'old idle and starting polls are not the end');
    assert.deepEqual(await run([['idle'], ['idle', 2000]]), ['idle', 2], 'a reply newer than the wait ends it');
    assert.deepEqual(await run([['closed']]), ['closed', 1]);
    assert.deepEqual(await run([['idle'], ['exited']]), ['exited', 2]);
}
// wait: Homebase restarting mid-wait is retried; unbroken failures past patience end it
{
    const down = () => Object.assign(new Error('Homebase is not reachable: fetch failed'), { unreachable: true });
    let i = 0, t = 0;
    const base = { every: 1, print: () => {}, now: () => t++ };
    const done = await wait(['h'], {}, { ...base, get: async () => { if (i++ < 3) { throw down(); } return { id: 'h0000000', title: 'h', status: 'closed', done: true }; } });
    assert.equal(done[0].status, 'closed');
    await assert.rejects(wait(['h'], {}, { ...base, patience: 5, get: async () => { throw down(); } }), /not reachable/);
    await assert.rejects(wait(['h'], {}, { ...base, get: async () => { throw new Error('boom'); } }), /boom/);
}
console.log('ok helper wait');
// a GET to a Homebase that accepts but never answers (hung mid-reload) gives up as unreachable, so wait retries instead of hanging
{
    const dir = mkdtempSync(join(tmpdir(), 'hb-api-'));
    writeToken(dir, 't');
    const server = createServer(() => {}).listen(0);
    await new Promise(r => server.once('listening', r));
    const env = { HOMEBASE_DIR: dir, HOMEBASE_PORT: String(server.address().port) };
    await assert.rejects(api('/api/helpers/x', { env, timeoutMs: 50 }), e => e.unreachable === true);
    server.closeAllConnections();
    server.close();
}
console.log('ok helper api timeout');

// send: a reload (ship, then `helper send` at once) refuses it with 503 or has no server for a moment: sent again, never dropped
{
    const restarting = () => Object.assign(new Error('Homebase is restarting'), { status: 503 });
    const down = () => Object.assign(new Error('Homebase is not reachable: fetch failed'), { unreachable: true });
    const seq = [restarting(), down(), null];
    let posts = 0, t = 0;
    const opts = { every: 1, now: () => t++ };
    assert.equal(await sendTo(async () => { posts++; const e = seq.shift(); if (e) { throw e; } return 'sent'; }, opts), 'sent');
    assert.equal(posts, 3);
    await assert.rejects(sendTo(async () => { throw restarting(); }, { ...opts, patience: 5 }), /restarting/);
    posts = 0;
    await assert.rejects(sendTo(async () => { posts++; throw Object.assign(new Error('closed'), { status: 409 }); }, opts), /closed/);
    assert.equal(posts, 1, 'a real refusal is not retried');
}
console.log('ok helper send retry');

// board nesting: the helper's chat names its parent; the parent gets it as an agent, so its row nests there with helperSession
// a helper saved without a branch keeps its worktree path, so the milestone filter can place its row
{
    helpers.clear();
    const h = { id: uuid(1), parent: P, title: 'Add dimension renaming', at: now, closedAt: now + 1, kept: 'kept: unmerged commits', branch: null, cwd: '/w/.claude/worktrees/2263-dimension-links-only' };
    const plain = { id: uuid(2), parent: P, title: 'Look around', at: now, closedAt: now + 1, kept: 'kept', branch: null, cwd: '/w' };
    helpers.set(h.id, h);
    helpers.set(plain.id, plain);
    const list = [{ id: P, project: 'alpha', tmux: 'cc-00000090', agents: [] }, { id: uuid(1), project: 'alpha', prs: [] }, { id: uuid(2), project: 'alpha', prs: [] }];
    nestHelpers(list, new Set(), now + 10);
    const [a, b] = list[0].agents;
    assert.ok(a.worktreePath.endsWith('2263-dimension-links-only'));
    assert.equal(b.worktreePath, null, 'a helper in the main checkout has none');
    assert.equal(inMilestone({ ...a, pr: null, prState: null }, { id: 1, issues: new Set([2273]) }), false);
}
{
    helpers.clear();
    const open = { id: uuid(1), parent: P, title: 'Fix it', at: now, closedAt: null, branch: 'helper/fix-it', cwd: '/x/alpha/.claude/worktrees/fix-it' };
    const shut = { id: uuid(2), parent: P, title: 'Old one', at: now, closedAt: now + 1, kept: 'kept: unmerged commits', branch: null, cwd: '/x/alpha' };
    const merged = { id: uuid(4), parent: P, title: 'Merged', at: now, closedAt: now + 1, kept: null, branch: null, cwd: '/x/alpha' };
    const gone = { id: uuid(3), parent: P, title: 'Aged out', at: now, closedAt: now + 1, branch: null, cwd: '/x/alpha' };
    [open, shut, gone, merged].forEach(h => helpers.set(h.id, h));
    const list = [
        { id: P, project: 'alpha', tmux: 'cc-00000090', agents: [] },
        { id: uuid(1), project: 'alpha', status: 'working', step: 'running npm test', lastActivity: now + 5, prs: [], files: [], head: '2284-x' },
        { id: uuid(2), project: 'alpha', status: 'idle', lastReply: 'Looked.\nTLDR: nothing wrong', prs: [] },
        { id: uuid(4), project: 'alpha', status: 'idle', prs: [] }
    ];
    nestHelpers(list, new Set(['cc-00000001']), now + 10);
    assert.deepEqual([list[1].parentId, list[1].helper], [P, { closed: null, tmux: 'cc-00000001', driver: 'tmux' }]);
    assert.equal(list[2].helper.closed, 'Closed — Re-open it from its row to continue');
    assert.deepEqual(list[0].agents.map(a => [a.id, a.status, a.helperClosed]), [[uuid(1), 'running', false], [uuid(2), 'done', true]], 'an aged-out or merged closed helper has no row, a kept one does');
    assert.equal(list[0].agents[0].step, 'running npm test');
    assert.deepEqual(list[0].agents[0].branches, ['helper/fix-it', '2284-x'], 'and the branch its folder has now, after a cd into an MR worktree');
    assert.equal(list[0].agents[1].tldr, 'nothing wrong');
    const items = workItems(list.map(s => ({ ...s, lastActivity: now })), () => null, now + 10);
    const row = items.find(i => i.key === uuid(1));
    assert.deepEqual([row.sessionId, row.helperSession, row.helperClosed, row.agentStatus], [P, uuid(1), false, 'running']);
    assert.equal(items.find(i => i.key === uuid(2)).helperClosed, true);
    // a closed helper is read-only: a send is refused before any tmux is touched (it would resume it)
    await assert.rejects(send(uuid(2), 'hi', { cwd: '/x', updated: now }, { tm: async () => { throw new Error('touched tmux'); }, reg: async () => new Map() }),
        { status: 409, message: 'Closed — Re-open it from its row to continue' });
    helpers.clear();
}
// a stream helper whose child is gone mid-turn (sessions.mjs attachStream sets 'stopped'): a stopped row Continue resumes, not a working one
{
    helpers.clear();
    delete process.env.HOMEBASE_HELPER_DRIVER;
    const h = { id: uuid(1), parent: P, title: 'Address review', at: now, closedAt: null, branch: null, cwd: '/x/alpha' };
    helpers.set(h.id, h);
    const list = [{ id: P, project: 'alpha', tmux: 'cc-00000090', agents: [] }, { id: uuid(1), project: 'alpha', status: 'stopped', step: 'pushing', prs: [] }];
    assert.equal(helperView(h, list, new Set(), now + 10).done, true, 'a wait on it returns');
    nestHelpers(list, new Set(), now + 10);
    assert.deepEqual([list[0].agents[0].status, list[0].agents[0].stopReason], ['stopped', 'interrupted']);
    process.env.HOMEBASE_HELPER_DRIVER = 'tmux';
    helpers.clear();
}
console.log('ok helper nesting');

// the reaper: which open registered helpers close, and why; everything else is left alone
{
    const M = 60_000, T = now + 48 * 3600_000;
    const h = (n, extra = {}) => [uuid(n), { id: uuid(n), parent: P, title: `h${n}`, at: now, closedAt: null, branch: null, cwd: '/x', ...extra }];
    const live = new Set(['cc-00000090', ...[2, 3, 4, 5, 6, 7, 8, 9].map(n => `cc-0000000${n}`)]); // h1's claude exited
    const reg = new Map([h(1), h(2), h(3), h(4), h(5), h(6), h(7), h(8, { closedAt: now }), h(9, { parent: Q })]);
    const s = (n, extra) => ({ id: uuid(n), status: 'idle', asking: false, needsYou: false, lastActivity: T - M, ...extra });
    const list = [
        { id: P, tmux: 'cc-00000090', lastActivity: T },
        s(1, { status: 'working' }),
        s(2, { lastActivity: T - 31 * M }), // idle 31 min
        s(3, { lastActivity: T - 29 * M }), // idle 29 min: stays
        s(4, { asking: true, status: 'waiting', lastActivity: T - 25 * 3600_000 }), // asks for 25 h
        s(5, { needsYou: true, lastActivity: T - 23 * 3600_000 }), // waits on you for 23 h: stays
        s(6, { needsYou: true, lastActivity: T - 31 * M }), // waits on you, quiet 31 min: not idle, stays
        s(7, { status: 'working', lastActivity: T - 5 * 3600_000 }), // working: stays
        s(8, { lastActivity: now }), // closed: never touched again
        s(9, { lastActivity: T - 2 * M }) // parent Q has no session and no tmux: gone, and h9 is idle
    ];
    assert.deepEqual(reapDecisions(reg, list, live, T), [
        { id: uuid(1), why: 'its claude exited' },
        { id: uuid(2), why: 'idle for 30 min' },
        { id: uuid(4), why: 'waited on you for 24 h' },
        { id: uuid(9), why: 'its parent chat is gone' }
    ]);
    // parent gone: only after 10 min, and never while the helper works
    const parentList = (ago, status) => [{ id: P, tmux: 'cc-00000090', lastActivity: T - ago }, s(3, { status, lastActivity: T - M })];
    const one = new Map([h(3)]), noParent = new Set(['cc-00000003']);
    assert.deepEqual(reapDecisions(one, parentList(11 * M, 'idle'), noParent, T), [{ id: uuid(3), why: 'its parent chat is gone' }]);
    assert.deepEqual(reapDecisions(one, parentList(9 * M, 'idle'), noParent, T), [], 'gone for under 10 min');
    assert.deepEqual(reapDecisions(one, parentList(11 * M, 'working'), noParent, T), [], 'still working');
    // a parent closed as idle (idle.mjs) resumes on open: a helper waiting on you stays answerable
    assert.deepEqual(reapDecisions(one, [parentList(11 * M)[0], s(3, { needsYou: true, lastActivity: T - M })], noParent, T), [], 'needs you');
    assert.deepEqual(reapDecisions(one, [parentList(11 * M)[0], s(3, { asking: true, status: 'waiting', lastActivity: T - M })], noParent, T), [], 'asking');
    assert.deepEqual(reapDecisions(one, parentList(11 * M, 'idle'), new Set(['cc-00000003', 'cc-00000090']), T), [], 'parent alive');
    // an idle-closed parent is reopenable, not gone: its idle and finished helpers stay too
    {
        const dir = mkdtempSync(join(tmpdir(), 'hb-idlec-'));
        writeFileSync(join(dir, 'idle-closed.json'), JSON.stringify({ [P]: { at: T, cwd: '/x', tmux: 'cc-00000090' } }));
        loadIdleClosed(dir);
        assert.deepEqual(reapDecisions(one, parentList(11 * M, 'idle'), noParent, T), [], 'parent idle-closed');
        assert.deepEqual(reapDecisions(one, parentList(11 * M, 'waiting'), noParent, T), [], 'parent idle-closed, helper finished');
        loadIdleClosed(mkdtempSync(join(tmpdir(), 'hb-idlec-')));
        assert.deepEqual(reapDecisions(one, parentList(11 * M, 'idle'), noParent, T), [{ id: uuid(3), why: 'its parent chat is gone' }], 'really gone again');
    }
    // a just-started helper whose tmux the cache doesn't list yet is not exited
    assert.deepEqual(reapDecisions(new Map([h(1, { at: T - 2000 })]), list, live, T), []);

    // nothing loaded yet (empty sessions or tmux list after a restart) reaps nothing; an unknown activity is not idleness since the start
    assert.deepEqual(reapDecisions(reg, [], live, T), [], 'no sessions loaded');
    assert.deepEqual(reapDecisions(reg, list, new Set(), T), [], 'no tmux list');
    const noActivity = new Map([h(2, { at: T - 5 * 3600_000 })]);
    assert.deepEqual(reapDecisions(noActivity, [{ id: P, tmux: 'cc-00000090', lastActivity: T }, s(2, { lastActivity: null })], live, T), [], 'activity unknown: not idle since h.at');
    assert.deepEqual(reapDecisions(noActivity, [{ id: P, tmux: 'cc-00000090', lastActivity: T }, s(2, { lastActivity: null, updated: T - 31 * M })], live, T), [{ id: uuid(2), why: 'idle for 30 min' }]);
    const reopened = new Map([h(2, { at: T - 5 * 3600_000, reopenedAt: T - M })]);
    assert.deepEqual(reapDecisions(reopened, [{ id: P, tmux: 'cc-00000090', lastActivity: T }, s(2, { lastActivity: null, updated: T - 31 * M })], live, T), [], 'just re-opened: not idle');

    // reapHelpers closes each through the given close, keeps going past a failure, and returns the closed ids
    helpers.clear();
    reg.forEach((v, k) => helpers.set(k, v));
    const tried = [];
    const closed = await reapHelpers(mkdtempSync(join(tmpdir(), 'hb-reap-')), list, live, T, async id => {
        tried.push(id);
        if (id === uuid(2)) {
            throw new Error('git busy');
        }
    });
    assert.deepEqual(tried, [uuid(1), uuid(2), uuid(4), uuid(9)]);
    assert.deepEqual(closed, [uuid(1), uuid(4), uuid(9)]);

    // a send that just started a turn (its live state, newer than the polled list) keeps the helper open
    helpers.clear();
    helpers.set(...h(2));
    const busyList = [list[0], s(2, { lastActivity: T - 31 * M })];
    assert.deepEqual(await reapHelpers('/nowhere', busyList, live, T + M, async () => {}, id => (id === uuid(2) ? 'working' : null)), [], 'a send just arrived');

    // a Mac asleep is not idle: the 30 min count from the wake (a gap between reaper ticks), not from the last activity before it
    assert.deepEqual(reapDecisions(helpers, busyList, live, T, T - M), [], 'woke a minute ago');
    const W = T + 10 * 3600_000, sleepy = [{ id: P, tmux: 'cc-00000090', lastActivity: W }, s(2, { lastActivity: T - M })];
    const reaped = [];
    for (let t = W; t <= W + 31 * M; t += M) {
        reaped.push(...await reapHelpers('/nowhere', sleepy, live, t, async () => {}, () => null));
        if (t < W + 30 * M) {
            assert.deepEqual(reaped, [], `reaped ${(t - W) / M} min after the wake`);
        }
    }
    assert.deepEqual(reaped, [uuid(2)], 'closed once idle 30 min after the wake');
    helpers.clear();
}
console.log('ok helper reaper');

// /clear gives the main chat a new session id in the same tmux: its helpers follow it there (list, send, nesting, reaper)
{
    helpers.clear();
    const dir = mkdtempSync(join(tmpdir(), 'hb-help-'));
    const h = await startHelper(dir, parent, { brief: 'x', title: 'Survive clear', worktree: false }, fakes().opts);
    assert.equal(h.parentTmux, 'cc-00000090');
    const C = uuid(93), T = now + 3600_000;
    const list = () => [
        { id: P, tmux: 'cc-00000090', created: now - 1000, lastActivity: now - 1000, agents: [] }, // the cleared chat
        { id: C, tmux: 'cc-00000090', created: now, lastActivity: T, agents: [], clearedFrom: P }, // its successor
        { id: h.id, tmux: 'cc-00000001', status: 'idle', lastActivity: T - 60_000, agents: [] }
    ];
    assert.equal(parentOf(list(), 'cc-00000090').id, C, 'the caller is the chat now in that tmux');
    assert.equal(parentTmux(h), parentOf(list(), 'cc-00000090').tmux, 'list and send still find the helper');
    const l = list();
    nestHelpers(l, new Set(['cc-00000090', 'cc-00000001']), T);
    assert.deepEqual([l[2].parentId, l[0].agents.length, l[1].agents.map(a => a.id)], [C, 0, [h.id]], 'nested under the successor');
    assert.deepEqual(reapDecisions(helpers, list(), new Set(['cc-00000090', 'cc-00000001']), T), [], 'the old id being quiet is not a gone parent');
    // an entry saved before parentTmux falls back to the tmux named after its parent
    assert.equal(parentTmux({ parent: P }), 'cc-00000090');
    helpers.clear();
}
console.log('ok helper parent survives /clear');

// a finished helper closes once its report was read (`wait`/`read`); a re-open resumes it in the same worktree
{
    const M = 60_000, T = now + 3600_000;
    const live = new Set(['cc-00000090', 'cc-00000001']);
    const sess = extra => [{ id: P, tmux: 'cc-00000090', lastActivity: T }, { id: uuid(1), status: 'idle', asking: false, needsYou: false, lastActivity: T - M, lastReply: 'Done.\nTLDR: ok', lastReplyAt: T - M, ...extra }];
    const reg = extra => new Map([[uuid(1), { id: uuid(1), parent: P, parentTmux: 'cc-00000090', title: 'h', at: now, closedAt: null, branch: null, cwd: '/x', ...extra }]]);
    assert.deepEqual(reapDecisions(reg(), sess(), live, T), [], 'not read yet: stays');
    // reading a done helper marks its reply delivered; a working one marks nothing
    const r = reg().get(uuid(1));
    readHelper(r, sess({ status: 'working' }), live, T);
    assert.equal(r.reportRead, undefined);
    readHelper(r, sess(), live, T);
    assert.equal(r.reportRead, T - M);
    assert.deepEqual(reapDecisions(new Map([[r.id, r]]), sess(), live, T), [{ id: uuid(1), why: 'finished: its report was read' }]);
    assert.deepEqual(reapDecisions(new Map([[r.id, r]]), sess({ lastReplyAt: T }), live, T), [], 'a newer reply than the one read: stays');
    assert.deepEqual(reapDecisions(new Map([[r.id, { ...r, sentAt: T - M / 2 }]]), sess(), live, T), [], 'sent a message after the reply: stays');
    assert.deepEqual(reapDecisions(new Map([[r.id, r]]), sess({ needsYou: true }), live, T), [], 'waits on the user: stays');
    assert.deepEqual(reapDecisions(new Map([[r.id, r]]), sess({ status: 'working' }), live, T), [], 'mid-task: stays');
}
console.log('ok helper closes when finished');

// closing a helper whose branch and worktree are already gone (merged and cleaned up elsewhere) says so, not "kept: unmerged"
{
    const dir = mkdtempSync(join(tmpdir(), 'hb-help-'));
    helpers.clear();
    const { opts } = fakes();
    const h = await startHelper(dir, parent, { brief: 'x', title: 'Gone already' }, opts);
    const gone = async args => {
        if (args.includes('--verify')) {
            throw new Error('not a valid ref');
        }
        throw new Error('bad revision');
    };
    assert.deepEqual(await closeHelper(dir, h.id, {}, { ...opts, git: gone, exists: () => false }), { id: h.id, worktree: 'gone', branch: 'gone' });
    assert.equal(helpers.get(h.id).kept, null);
}
console.log('ok close already gone');

// close keeps the worktree and branch while the branch has unmerged commits; a re-open brings the closed helper back
{
    const dir = mkdtempSync(join(tmpdir(), 'hb-help-'));
    helpers.clear();
    const { tmuxCalls, gitCalls, opts } = fakes();
    const h = await startHelper(dir, parent, { brief: 'x', title: 'Keep me' }, opts);
    const unmerged = async args => {
        gitCalls.push(args);
        if (args.includes('--is-ancestor')) {
            throw new Error('not an ancestor');
        }
        return { stdout: args.includes('--count') ? '2\n' : '' };
    };
    gitCalls.length = 0;
    assert.deepEqual(await closeHelper(dir, h.id, {}, { ...opts, git: unmerged }), { id: h.id, worktree: 'kept: unmerged commits', branch: 'kept: not merged' });
    assert.ok(!gitCalls.some(a => a.includes('remove') || a.includes('branch')), 'nothing removed');
    assert.ok(helpers.get(h.id).closedAt);
    // re-open: open again, same worktree (kept, so nothing re-added), tmux driver resumes it in its tmux
    tmuxCalls.length = gitCalls.length = 0;
    await reopenHelper(dir, h.id, { ...opts, exists: () => true });
    assert.equal(helpers.get(h.id).closedAt, null);
    assert.equal(helpers.get(h.id).reportRead, null);
    assert.deepEqual(tmuxCalls, [['new-session', '-d', ...tmuxSession(h.id, h.cwd)]]);
    assert.deepEqual(gitCalls, []);
    // use re-opens a closed helper by itself, its removed worktree added back
    await closeHelper(dir, h.id, {}, opts);
    gitCalls.length = 0;
    assert.equal(await autoReopen(dir, h.id, { ...opts, exists: () => false, start: false }), true);
    assert.ok(gitCalls.some(a => a.includes('worktree') && a.includes('add')), 'worktree gone: added back');
    await closeHelper(dir, h.id, {}, opts);
    assert.equal(await autoReopen(dir, h.id, { ...opts, exists: () => true, start: false }), true);
    assert.equal(helpers.get(h.id).closedAt, null);
    assert.equal(await autoReopen(dir, h.id, { ...opts, exists: () => true }), false, 'an open helper is left alone');
    // a removed worktree is added back on its branch, or on a new one when the branch went too
    await closeHelper(dir, h.id, {}, opts);
    gitCalls.length = 0;
    await reopenHelper(dir, h.id, { ...opts, exists: () => false });
    assert.deepEqual(gitCalls, [['-C', '/x/alpha', 'worktree', 'prune'], ['-C', '/x/alpha', 'worktree', 'add', h.cwd, h.branch]]);
    await closeHelper(dir, h.id, {}, opts);
    gitCalls.length = 0;
    const noBranch = async args => {
        gitCalls.push(args);
        if (args.length === 6) {
            throw new Error('invalid reference');
        }
        return { stdout: '' };
    };
    await reopenHelper(dir, h.id, { ...opts, git: noBranch, exists: () => false });
    assert.deepEqual(gitCalls.at(-1), ['-C', '/x/alpha', 'worktree', 'add', '-b', h.branch, h.cwd, h.base], 'a deleted branch starts again from its base');
    // a worktree folder deleted by hand is still registered: pruned first, or `worktree add` refuses the path
    await closeHelper(dir, h.id, {}, opts);
    let pruned = false;
    const stale = async args => {
        if (args.includes('prune')) {
            pruned = true;
        } else if (args.includes('add') && !pruned) {
            throw Object.assign(new Error('add'), { stderr: `fatal: '${h.cwd}' is a missing but already registered worktree` });
        }
        return { stdout: '' };
    };
    await reopenHelper(dir, h.id, { ...opts, git: stale, exists: () => false });
    assert.equal(helpers.get(h.id).closedAt, null);
    // an open helper is left alone; a re-open over the limit is refused
    tmuxCalls.length = 0;
    await reopenHelper(dir, h.id, opts);
    assert.deepEqual(tmuxCalls, []);
    for (let i = 0; i < PER_PARENT - 1; i++) {
        await startHelper(dir, parent, { brief: 'x', title: `f${i}`, worktree: false }, opts);
    }
    await closeHelper(dir, h.id, {}, opts);
    await startHelper(dir, parent, { brief: 'x', title: 'last', worktree: false }, opts);
    await assert.rejects(reopenHelper(dir, h.id, { ...opts, exists: () => true }), { status: 429 });
    helpers.clear();
}
console.log('ok helper reopen');

const DAY = 24 * 3600_000;
// closed helpers: hidden once nothing is left to re-open, forgotten a day after closing unless kept for unmerged work
{
    helpers.clear();
    const dir = mkdtempSync(join(tmpdir(), 'hb-prune-'));
    const mk = (n, extra) => helpers.set(uuid(n), { id: uuid(n), parent: P, title: `H${n}`, at: now, cwd: '/x', ...extra });
    mk(1, { closedAt: now - DAY - 1, kept: null });
    mk(2, { closedAt: now - DAY - 1, kept: 'kept: unmerged commits' });
    mk(3, { closedAt: now - 1000, kept: null });
    mk(4, { closedAt: null });
    assert.deepEqual([isHidden(helpers.get(uuid(1))), isHidden(helpers.get(uuid(2))), isHidden(helpers.get(uuid(3))), isHidden(helpers.get(uuid(4)))], [true, false, true, false]);
    assert.deepEqual(await pruneHelpers(dir, now), [uuid(1)]);
    assert.deepEqual([...helpers.keys()], [uuid(2), uuid(3), uuid(4)]);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'helpers.json'), 'utf8')).map(h => h.id), [uuid(2), uuid(3), uuid(4)]);
    assert.deepEqual(await pruneHelpers(dir, now), []);
}
console.log('ok helper prune');

// a <synthetic> reply Claude Code writes itself ("No response requested." for a turn a restart cut off) is no report
{
    const { summarize } = await import('../../server/sessions.mjs');
    const at = '2026-12-04T13:45:00.000Z', later = '2026-12-04T13:45:02.000Z';
    const s = summarize([
        { type: 'assistant', sessionId: uuid(1), timestamp: at, message: { model: 'claude', content: [{ type: 'text', text: 'Halfway.' }] } },
        { type: 'assistant', sessionId: uuid(1), timestamp: later, message: { model: '<synthetic>', content: [{ type: 'text', text: 'No response requested.' }] } }
    ], 60_000);
    assert.deepEqual([s.lastReply, s.lastReplyAt], ['Halfway.', Date.parse(at)]);
}
console.log('ok synthetic reply is no report');

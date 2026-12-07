import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// start from issue: slug, assignee guard, request validation, worktree reuse (in a temp repo, never a real one)
{
    const { branchSlug, takenBy, startPrompt, validateStart, prepareWorktree, startIssue } = await import('../../server.mjs');

    assert.equal(branchSlug('Sprint 12: Fix login redirect!'), 'sprint-12-fix-login-redirect');
    assert.equal(branchSlug('../../etc/passwd; rm -rf ~'), 'etc-passwd-rm-rf');
    assert.equal(branchSlug('é'), 'issue');
    const long = branchSlug('word '.repeat(30));
    assert.ok(long.length <= 40 && /^[a-z0-9-]+$/.test(long) && !long.endsWith('-'), long);

    const me = { username: 'tester' }, ann = { username: 'ann', name: 'Ann' };
    assert.equal(takenBy([], me), null, 'unassigned: anybody');
    assert.equal(takenBy([me, ann], me), null, 'me among the assignees');
    assert.equal(takenBy([ann], me), 'Ann');
    assert.equal(takenBy([ann], null), 'Ann', 'unknown me never takes it');
    assert.equal(startPrompt(7, []), 'Assign #7 to me first (it is unassigned), then implement it.');
    assert.equal(startPrompt(7, [ann]), 'Implement #7');

    const repos = new Map([['alpha', { host: 'gitlab.com', path: 'acme/alpha' }], ['beta', { host: 'github.com', path: 'acme/beta' }]]);
    assert.deepEqual(validateStart({ project: 'alpha', iid: 12 }, repos), { project: 'alpha', iid: '12', repo: repos.get('alpha') });
    assert.deepEqual(validateStart({ project: 'beta', iid: 3 }, repos), { project: 'beta', iid: '3', repo: repos.get('beta') }, 'a GitHub project starts too');
    const statusOf = body => { try { validateStart(body, repos); } catch (e) { return e.status; } };
    for (const [body, status] of [[{ project: 'alpha', iid: '1; rm' }, 400], [{ project: 'alpha', iid: '-1' }, 400], [{ project: 'alpha' }, 400], [null, 400],
        [{ project: 'nope', iid: 1 }, 404], [{ project: '__proto__', iid: 1 }, 404]]) {
        assert.equal(statusOf(body), status, JSON.stringify(body));
    }

    // a temp repo with an origin: the issue branch is made from origin/main without a push, then reused
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'hb-start-')));
    const origin = join(root, 'origin.git'), repo = join(root, 'repo');
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
    execFileSync('git', ['clone', '-q', origin, repo], { stdio: 'ignore' });
    const g = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' });
    g('commit', '-q', '--allow-empty', '-m', 'init');
    g('push', '-q', 'origin', 'HEAD:main');
    g('fetch', '-q', 'origin');

    const first = await prepareWorktree(repo, '12', 'Fix: login', 'origin/main');
    assert.deepEqual([first.dir, first.reused, existsSync(first.dir)], [join(repo, '.claude', 'worktrees', '12-fix-login'), false, true]);
    assert.equal(g('rev-parse', '12-fix-login').trim(), g('rev-parse', 'origin/main').trim());
    assert.equal(g('ls-remote', '--heads', 'origin').includes('12-fix-login'), false, 'nothing pushed');
    assert.deepEqual(await prepareWorktree(repo, '12', 'Another title', 'origin/main'), { dir: first.dir, reused: true });
    g('worktree', 'remove', first.dir);
    const again = await prepareWorktree(repo, '12', 'Another title', 'origin/main');
    assert.deepEqual([again.dir, again.reused], [first.dir, false], 'an existing branch without a worktree gets one under its own name');

    // the endpoint: someone else's issue stops before anything is touched; mine reuses the worktree's chat
    const issue = assignees => async () => ({ title: 'Fix: login', assignees });
    const base = { repos, meOf: async () => me, dirOf: async () => repo, tmux: async () => { throw new Error('no tmux'); } };
    const e = await startIssue({ project: 'alpha', iid: 12 }, { ...base, issueOf: issue([ann]) }).catch(x => x);
    assert.deepEqual([e.status, e.message], [403, 'Assigned to Ann, only they can start it']);
    const r = await startIssue({ project: 'alpha', iid: 12 }, { ...base, issueOf: issue([me]), known: async () => [{ id: 'sess1', cwd: first.dir }] }).catch(x => x);
    assert.deepEqual([r.sessionId, r.reused], ['sess1', true]);
    const gh = await startIssue({ project: 'beta', iid: 12 }, { ...base, issueOf: issue([me]), known: async () => [{ id: 'sess2', cwd: first.dir }] }).catch(x => x);
    assert.deepEqual([gh.sessionId, gh.reused], ['sess2', true], 'a GitHub issue starts the same way');
    assert.match(startPrompt(7, [], true, 'gh'), /`gh issue view 7 --comments`/);
    // a fresh start names the chat up front with the prompt as its first message: Claude writes no transcript before one, so an
    // unsent prompt left the chat off the board; it returns at once with the session id, nothing waits on a transcript
    const made = [];
    const sent = await startIssue({ project: 'beta', iid: 14 }, { ...base, issueOf: issue([]), nap: async () => {}, trustMs: 0, newId: () => 'id-14',
        tmux: async a => { made.push(a); return { stdout: '' }; }, transcripts: async () => { throw new Error('no wait'); } });
    assert.deepEqual([sent.sessionId, sent.tmux, sent.reused], ['id-14', 'cc-new-beta-14', false]);
    assert.match(made[0].at(-1), /--session-id id-14 -- 'Assign #14 to me first \(it is unassigned\), then implement it\.'$/);
    assert.ok(!made.some(a => a[0] === 'send-keys'), 'nothing typed into the composer');
    // a chat left by an earlier start with its prompt still unsent in the composer gets it sent
    const keys = [];
    const leftover = await startIssue({ project: 'beta', iid: 14 }, { ...base, issueOf: issue([]), nap: async () => {}, trustMs: 0, waitMs: 1000, known: async () => [], transcripts: async () => [],
        tmux: async a => {
            if (a[0] === 'new-session') { throw new Error('duplicate session: cc-new-beta-14'); }
            if (a[0] === 'display-message') { return { stdout: `${join(repo, '.claude', 'worktrees', '14-fix-login')}\n` }; }
            if (a[0] === 'capture-pane') { return { stdout: '❯ Assign #14 to me first (it is unassigned), then implement it.\n' }; }
            keys.push(a);
        } });
    assert.deepEqual([leftover.tmux, keys], ['cc-new-beta-14', [['send-keys', '-t', 'cc-new-beta-14', 'Enter']]]);
    assert.match(startPrompt(7, [], true), /`glab issue view 7 --comments`/);

    // one issue lookup for both forges: GitHub's payload as GitLab's shape, a PR number is no issue
    const { fetchIssue } = await import('../../server/forge.mjs');
    const calls = [];
    const fake = answer => async (repo, path) => { calls.push(path); return answer; };
    assert.deepEqual(await fetchIssue({ host: 'github.com', path: 'acme/beta' }, '5', fake({ title: 'T', assignees: [{ login: 'ann' }], milestone: { title: 'v2' } })),
        { title: 'T', assignees: [{ name: 'ann', username: 'ann' }], milestone: { title: 'v2' } });
    assert.deepEqual(await fetchIssue({ host: 'gitlab.com', path: 'acme/alpha' }, '5', fake({ title: 'G', assignees: [{ name: 'Ann', username: 'ann' }], milestone: null })),
        { title: 'G', assignees: [{ name: 'Ann', username: 'ann' }], milestone: null });
    assert.deepEqual(calls, ['repos/acme/beta/issues/5', 'projects/acme%2Falpha/issues/5']);
    await assert.rejects(fetchIssue({ host: 'github.com', path: 'acme/beta' }, '6', fake({ title: 'PR', pull_request: {} })));
}

// manual mode: claudeLine adds the rule only for manual chats, and a marked chat keeps it on resume
{
    const { claudeLine } = await import('../../server/tmux.mjs');
    const { MANUAL_RULE, markManual, isManual } = await import('../../server/manual.mjs');
    const { mkdtempSync } = await import('node:fs');
    assert.ok(!claudeLine('', '/none', { saver: false, checks: '', mcp: false }).includes('Manual mode'));
    assert.ok(!claudeLine('', '/none', { saver: false, manual: false, checks: '', mcp: false }).includes('Manual mode'));
    assert.match(claudeLine(' --resume x', '/none', { saver: false, manual: true, checks: '', mcp: false }), /^PATH='.*\/bin':\$PATH claude --append-system-prompt 'Manual mode: .*' --resume x$/);
    assert.ok(claudeLine('', '/none', { saver: false, manual: true, checks: '', mcp: false }).includes(MANUAL_RULE));

    process.env.HOMEBASE_DIR = mkdtempSync(join(tmpdir(), 'hb-manual-'));
    markManual('aaaaaaaa-1111');
    markManual('bad id; rm');
    assert.deepEqual([isManual('aaaaaaaa-1111'), isManual('bbbbbbbb-2222'), isManual('bad id; rm')], [true, false, false]);

    // typing into a chat that runs on its own switches it: helpers and issue/MR chats, never a chat the user opened
    const { switchesToManual, unmarkManual, MANUAL_SWITCH } = await import('../../server/manual.mjs');
    assert.deepEqual([true, false].map(h => switchesToManual({ tmux: 'cc-aaaaaaaa' }, h)), [true, false]);
    assert.ok(switchesToManual({ tmux: 'cc-new-alpha-12' }), 'issue chat');
    assert.ok(switchesToManual({ tmux: 'cc-new-alpha-review-9' }), 'review chat');
    assert.ok(!switchesToManual({ tmux: 'cc-new-alpha' }), 'new project chat');
    assert.ok(!switchesToManual({ tmux: 'cc-new-alpha-12', manual: true }), 'already manual');
    assert.ok(!switchesToManual(null, true));
    assert.ok(MANUAL_SWITCH.includes(MANUAL_RULE) && MANUAL_SWITCH.includes('homebase manual off'));
    markManual('cccccccc-3333');
    unmarkManual('aaaaaaaa-1111');
    assert.deepEqual([isManual('aaaaaaaa-1111'), isManual('cccccccc-3333')], [false, true]);
    unmarkManual('zzzzzzzz-0000'); // not marked: no error
    delete process.env.HOMEBASE_DIR;
}

// manual mode talks first: its prompt is read-only discussion, and the board's Plan it is a canned button
{
    const { startPrompt } = await import('../../server.mjs');
    const { canned, cannedLabel } = await import('../../web/src/lib/canned.ts');
    assert.match(startPrompt(9, [], true), /^Read issue #9 with `glab issue view 9 --comments` .* Don't change code or start helpers until I say so\.$/);
    assert.equal(cannedLabel(startPrompt(9, [], true)), 'Start #9');
    assert.deepEqual(canned('plan'), { label: 'Plan it', message: "/grill-me Let's make the plan for this issue together." });
    assert.equal(cannedLabel(canned('plan').message), 'Plan it');

    // review button: only an MR on the review list starts, in the project's checkout
    const { startReview, reviewPrompt } = await import('../../server.mjs');
    const { FINDINGS_PROMPT, APPROVE_PROMPT } = await import('../../server/reviews.mjs');
    const rr = { url: 'https://gitlab.com/acme/alpha/-/merge_requests/9', iid: 9, project: 'acme/alpha' };
    const rbase = { request: async u => (u === rr.url ? rr : undefined), repos: new Map([['alpha', {}]]), dirOf: async () => '/tmp', tmux: async () => { throw new Error('no tmux'); } };
    const none = await startReview({ url: 'https://evil.example/x' }, rbase).catch(x => x);
    assert.equal(none.status, 404);
    const noTmux = await startReview({ url: rr.url }, rbase).catch(x => x);
    assert.match(noTmux.message, /Starting Claude/, 'a listed MR gets as far as starting the chat');
    // a fresh start names the chat up front and returns at once, with no transcript to wait for (a GitHub PR too)
    const made = [];
    const fresh = await startReview({ url: rr.url }, { ...rbase, tmux: async a => { made.push(a); }, newId: () => 'id-9', transcripts: async () => { throw new Error('no wait'); } });
    assert.deepEqual([fresh.sessionId, fresh.tmux, fresh.reused], ['id-9', 'cc-new-alpha-review-9', false]);
    assert.match(made[0].at(-1), /--session-id id-9 -- .*Review MR !9/);
    // a session left by an earlier (timed-out) start is the chat: opened, never killed, and given the prompt if it never got it
    const typed = [];
    const left = pane => async a => {
        if (a[0] === 'new-session') { throw new Error('Command failed: tmux new-session\nduplicate session: cc-new-alpha-review-9'); }
        if (a[0] === 'display-message') { return { stdout: '/tmp\n' }; }
        if (a[0] === 'capture-pane') { return { stdout: pane }; }
        typed.push(a);
    };
    const resume = tm => startReview({ url: rr.url }, { ...rbase, tmux: tm, nap: async () => {}, waitMs: 1000, known: async () => [{ id: 'old1', tmux: 'cc-new-alpha-review-9' }], transcripts: async () => [] });
    const again = await resume(left('❯ \n'));
    assert.deepEqual([again.sessionId, again.reused], ['old1', true]);
    assert.ok(typed.some(a => a.includes('-l') || a.some(x => String(x).includes('Review MR !9'))), 'an empty leftover gets the prompt');
    typed.length = 0;
    await resume(left('❯ Review MR !9 of acme/alpha\n'));
    assert.equal(typed.length, 0, 'a leftover that has the prompt is left alone');
    assert.ok(!typed.some(a => a[0] === 'kill-session'));
    // tmux reports the pane's folder with symlinks resolved: a project folder reached through a symlink is still the same folder
    const target = realpathSync(mkdtempSync(join(tmpdir(), 'hb-link-')));
    const link = join(realpathSync(mkdtempSync(join(tmpdir(), 'hb-link-'))), 'l');
    execFileSync('ln', ['-s', target, link]);
    typed.length = 0;
    const viaLink = await startReview({ url: rr.url }, { ...rbase, dirOf: async () => link, tmux: async a => (a[0] === 'display-message' ? { stdout: `${target}\n` } : left('❯ Review MR !9 of acme/alpha\n')(a)), nap: async () => {}, waitMs: 1000, known: async () => [{ id: 'old1', tmux: 'cc-new-alpha-review-9' }], transcripts: async () => [] });
    assert.deepEqual([viaLink.sessionId, viaLink.reused], ['old1', true], 'symlinked folder');
    assert.ok(!typed.some(a => a[0] === 'kill-session'));
    assert.match(reviewPrompt(rr), /!9 of acme\/alpha .*review-gate skill, then the polish-loop skill.*glab \(mr view.*do not push, comment.*TLDR/);
    // a GitHub PR row gets the same chat with gh's commands and words, in the project of that name
    const gr = { url: 'https://github.com/contaas/alpha/pull/28', iid: 28, project: 'contaas/alpha', github: true };
    assert.match(reviewPrompt(gr), /Review PR #28 of contaas\/alpha .*gh \(pr view, pr diff\).*on GitHub or in the checkout/);
    assert.ok(!/glab|GitLab|MR/.test(reviewPrompt(gr) + FINDINGS_PROMPT(gr) + APPROVE_PROMPT(gr)));
    assert.match(FINDINGS_PROMPT(gr), /pulls\/28\/reviews/);
    assert.match(APPROVE_PROMPT(gr), /gh pr review 28 --approve/);
    const gres = await startReview({ url: gr.url }, { ...rbase, request: async u => (u === gr.url ? gr : undefined) }).catch(x => x);
    assert.match(gres.message, /Starting Claude/, 'a listed PR starts like an MR');
}

// feature mode: only a feature chat gets homebase-rules-feature.md after the normal rules, and keeps it on resume
{
    const { startFeature } = await import('../../server.mjs');
    const { rulesFile } = await import('../../server/tmux.mjs');
    const { isFeature } = await import('../../server/manual.mjs');
    const { mkdtempSync, writeFileSync, readFileSync } = await import('node:fs');
    process.env.HOMEBASE_DIR = mkdtempSync(join(tmpdir(), 'hb-feature-'));

    const d = mkdtempSync(join(tmpdir(), 'rf-')), out = mkdtempSync(join(tmpdir(), 'rfo-'));
    writeFileSync(join(d, 'homebase-rules.md'), 'tracked\n');
    writeFileSync(join(d, 'homebase-rules-feature.md'), 'feature\n');
    assert.equal(rulesFile(d, out), join(d, 'homebase-rules.md'), 'a normal chat: no feature rules');
    assert.equal(readFileSync(rulesFile(d, out, true), 'utf8'), 'tracked\n\nfeature\n', 'a feature chat: appended last');
    writeFileSync(join(d, 'homebase-rules.local.md'), 'mine');
    assert.equal(readFileSync(rulesFile(d, out, true), 'utf8'), 'tracked\n\nmine\n\nfeature\n', 'after the local rules too');
    assert.ok(!readFileSync(rulesFile(d, out), 'utf8').includes('feature'));

    // Claude writes its transcript only after the first message: none ever shows up here, so the id must be known up front
    const calls = [], main = { id: 'main-1111', cwd: '/w/app', home: '/w/app', project: 'app' };
    let naps = 0;
    const deps = { tmux: async a => { calls.push(a); return { stdout: '❯ \n' }; }, nap: async () => { naps++; }, transcripts: async () => [],
        known: async () => [main, { id: 'h1', cwd: '/w/h', parentId: 'main-1111' }], now: () => 1, newId: () => 'feat-2222-3333' };
    const statusOf = body => startFeature(body, deps).then(() => 200, e => e.status);
    assert.deepEqual(await Promise.all([{ session: 'main-1111' }, { session: 'main-1111', title: 'x'.repeat(501) }, { session: 'nope', title: 'X' }, { session: 'h1', title: 'X' }].map(statusOf)), [400, 400, 404, 404]);
    const r = await startFeature({ session: 'main-1111', title: 'Dark mode toggle' }, deps);
    assert.deepEqual([r.sessionId, r.tmux, r.dir], ['feat-2222-3333', 'cc-new-app-1-feature', '/w/app'], 'its id known without a transcript');
    assert.equal(naps, 0, 'returns at once: no wait for a transcript, so the page never times out');
    const ns = calls.find(a => a[0] === 'new-session');
    assert.ok(ns.includes('/w/app') && ns.at(-1).includes('rules-feature.md'), 'started with the feature rules');
    assert.ok(ns.at(-1).includes('--session-id feat-2222-3333') && ns.at(-1).includes('Feature: Dark mode toggle'), 'named up front, title as the first message');
    assert.deepEqual([isFeature('feat-2222-3333'), isFeature('main-1111')], [true, false], 'marked, so it is never taken for the main chat and a resume keeps the rules');
    delete process.env.HOMEBASE_DIR;
}

// fetches of one repo run one at a time, other repos in parallel
{
    const { fetchOnce } = await import('../../server/start.mjs');
    let running = 0, peak = 0;
    const run = async () => { peak = Math.max(peak, ++running); await new Promise(r => setTimeout(r, 10)); running--; };
    await Promise.all([fetchOnce('/a', run), fetchOnce('/a', run), fetchOnce('/a', run)]);
    assert.equal(peak, 1, 'same repo: never two fetches at once');
    await Promise.all([fetchOnce('/a', run), fetchOnce('/b', run)]);
    assert.equal(peak, 2, 'different repos: in parallel');
}

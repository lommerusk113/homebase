// Start on an issue, the view stays: with chat A open, Start on #30 starts its chat in the background. The open chat and the saved
// binding stay A, a row for the new chat appears and the card reads "starting…". Phase 2: a poll that misses A leaves the pane on A
// and saves nothing. Phase 6: the card reads "in progress" once that chat works (today it falls back to "not started"), and chat B
// merely naming #6 in its prompt makes no "starting" row and leaves #8's card alone.
// The server's own start (worktree, tmux, trust dialog) is played here when the page posts it: startIssue has its unit tests.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { IDS } from '../browser/fixture.mjs';
import { sleep } from './harness.mjs';

const A = IDS.master;
const openChat = `import('/core.js').then(c => import('/chat.js').then(m => c.state.focus || m.mainSession()?.id))`;
const card = n => `document.querySelector('#issues .card[data-key="issue:${n}"]')`;
const cardState = n => `${card(n)}?.querySelector('.st')?.textContent ?? null`;
const rows = `[...document.querySelectorAll('#masters tr[data-key]')].map(r => r.dataset.key)`;

export default async t => {

    const page = await t.browser();
    const base = `http://localhost:${t.port}/`;
    const alpha = join(t.home, 'repos', 'alpha');
    const started = { id: randomUUID() };
    page.route = q => {
        if (q.method !== 'POST') {
            return null;
        }
        if (q.url.includes('/api/issues/start')) { // what startIssue leaves behind: a worktree on 30-…, Claude in cc-new-alpha-30 with the prompt
            const dir = join(alpha, '.claude', 'worktrees', '30-start-it');
            mkdirSync(join(alpha, '.claude', 'worktrees'), { recursive: true });
            t.git(alpha, 'worktree', 'add', '-q', '-b', '30-start-it', dir);
            started.dir = dir;
            t.tmux(['new-session', '-d', '-s', 'cc-new-alpha-30', '-x', '200', '-y', '50', '-c', dir, '-e', 'FAKE_TURN_MS=6000', '-e', 'FAKE_TMUX=cc-new-alpha-30',
                process.execPath, t.env.HOMEBASE_CLAUDE_BIN, '--session-id', started.id, '--', 'Implement issue #30']);
            return { body: JSON.stringify({ ok: true, dir, tmux: 'cc-new-alpha-30', sessionId: started.id, reused: false }), headers: { 'content-type': 'application/json' } };
        }
        if (q.url.includes('/api/refresh')) {
            return { body: JSON.stringify({ refreshing: false, lastRefreshedAt: Date.now() }), headers: { 'content-type': 'application/json' } };
        }
        return { body: 'ok' }; // nothing else reaches the server: no send types into a chat
    };
    await page.goto(base);
    await page.ev(`localStorage.clear(); ${Object.entries({ tracked: '["alpha","beta","gamma"]', project: 'alpha', tab: 'issues', chat: A, 'auto-compact': '0' }).map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join(' ')}`);
    await page.goto(base);
    await page.waitFor(`localStorage.getItem('chat:alpha') === ${JSON.stringify(A)}`, { what: 'chat A bound' });
    await page.waitFor(`${card(30)}?.querySelector('.act-btn') && !${card(30)}.querySelector('.act-btn').disabled`, { what: 'the Start button on #30' });
    t.check(await page.ev(cardState(30)) === 'not started', 'card #30 reads not started');

    await page.clickOn(`${card(30)}.querySelector('.act-btn')`, 'Start on #30');
    // sample the pane, the binding, the card and the new chat's row until that chat has worked and finished
    const samples = [];
    for (const end = Date.now() + 14_000; Date.now() < end;) {
        const [open, bound, st, keys] = await Promise.all([page.ev(openChat), page.ev(`localStorage.getItem('chat:alpha')`), page.ev(cardState(30)), page.ev(rows)]);
        const s = await t.session(started.id);
        samples.push({ open, bound, st, row: keys.some(k => k.includes(started.id)), working: s?.status === 'working' });
        t.note('page', `open ${open === A ? 'A' : open} · saved ${bound === A ? 'A' : bound} · card "${st}" · new chat ${s ? s.status : 'not listed'}${keys.some(k => k.includes(started.id)) ? ', has a row' : ''}`);
        if (samples.some(x => x.working) && s && s.status !== 'working') {
            break;
        }
        await sleep(250);
    }
    t.check(samples.every(x => x.open === A && x.bound === A), 'the open chat and the saved binding stayed A throughout');
    t.check(samples.some(x => x.row), 'a row for the new chat appeared');
    t.check(samples.some(x => x.st === 'starting…'), 'the card read starting…');

    t.phase(2, 'select() only on a gesture: pickChat shows a fallback but never saves it');
    const without = (await t.sessions()).filter(s => s.id !== A);
    const before = page.route;
    page.route = q => (q.method === 'GET' && q.url.includes('/api/sessions') ? { body: JSON.stringify(without), headers: { 'content-type': 'application/json' } } : before(q));
    await sleep(3500); // a few polls without A
    const missing = { open: await page.ev(openChat), bound: await page.ev(`localStorage.getItem('chat:alpha')`) };
    page.route = before;
    t.check(missing.open === A && missing.bound === A, `a poll missing A left the pane and the binding on A (open ${missing.open}, saved ${missing.bound})`);

    t.phase(6, 'issue rows and cards from the Start-issue record or worktree, never from a prompt naming #N');
    // today the card needs a keyed work item on #30 (an MR), so a started chat without one reads "not started" again once the start returns
    t.check(samples.some(x => x.st === 'in progress'), `the card read in progress (${[...new Set(samples.map(x => x.st))].join(' → ')})`);
    t.check(samples.every(x => x.st !== 'in progress' || x.working || samples.slice(0, samples.indexOf(x)).some(y => y.working)), 'in progress only once the new chat worked');
    const card6 = await page.ev(cardState(6)); // Ann's #6: no MR covers it
    const b = await t.mainChat(alpha, { label: 'chat B', prompt: 'Have a look at #6 later', fakeEnv: { FAKE_TURN_MS: '8000' } });
    await t.until('chat B works', async () => (await t.session(b.id))?.status === 'working');
    await sleep(2000); // a board poll or two
    t.check(!(await page.ev(rows)).some(k => k.startsWith(`starting:${b.id}`)), 'no "starting" row for chat B');
    const after = await page.ev(cardState(6));
    t.check(after === card6, `card #6 unchanged (${card6} → ${after})`);
};

export const fixture = true;

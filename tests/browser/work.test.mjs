import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, rmSync, readFileSync, statSync, utimesSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { MR, IDS } from './fixture.mjs';
import { sleep } from './cdp.mjs';

const row = key => `document.querySelector('#masters tr[data-key="${key}"]')`;
const groups = `Object.fromEntries([...document.querySelectorAll('#masters .group')].map(g => [g.className.match(/g-([\\w-]+)/)[1], [...g.querySelectorAll('tr[data-key]')].map(r => r.dataset.key)]))`;

export default {
    'a forge that cannot be reached says so once on the board, in plain words': async ({ page, open }) => {
        await open({ project: 'gamma' });
        await page.waitFor(`document.querySelector('#masters .forge-note.err')`, { what: 'the forge line for gamma' });
        assert.equal(await page.ev(`document.querySelectorAll('#masters .forge-note.err').length`), 1);
        assert.doesNotMatch(await page.ev(`document.getElementById('masters').textContent`), /401|Unauthorized|fixture/, 'no CLI text in the page');
        await open();
        assert.equal(await page.ev(`document.querySelector('#masters .forge-note.err')`), null, 'alpha is reachable');
    },

    'closing a row\'s detail leaves the chat where it is': async ({ page, open }) => {
        await open();
        await page.waitFor(`${row(MR(102))} && ${row(MR(106))}`, { what: 'the rows' });
        const chat = `localStorage.getItem('chat')`, mine = await page.ev(chat);
        // a row of another session: opening it binds the chat there
        let key = null;
        for (const k of [MR(103), MR(107), MR(106), MR(102), MR(101), MR(105)]) {
            await page.ev(`${row(k)}.click()`);
            await page.waitFor(`import('/core.js').then(m => m.state.selected === ${JSON.stringify(k)})`, { what: `row ${k} selected` });
            if (await page.ev(chat) !== mine) {
                key = k;
                break;
            }
        }
        assert.ok(key, 'the fixture has a row of another session');
        await page.ev(`import('/chat.js').then(m => m.selectChat(${JSON.stringify(mine)}, { by: 'click' }))`); // back to my chat, the row still open
        await page.ev(`${row(key)}.click()`);
        await page.waitFor(`import('/core.js').then(m => m.state.selected === null)`, { what: 'the detail to close' });
        assert.equal(await page.ev(chat), mine);
    },

    'a scrolled board stays where it is when a row is opened and across its own redraws': async ({ page, open }) => {
        await open();
        await page.cmd('Emulation.setDeviceMetricsOverride', { width: 1440, height: 420, deviceScaleFactor: 1, mobile: false });
        try {
            const m = `document.getElementById('masters')`, last = `[...document.querySelectorAll('#masters tr[data-key]')].filter(r => r.checkVisibility()).at(-1)`;
            const frames = 'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))';
            // the whole board first: forge rows and review requests landing later move the rows (scroll anchoring shifts scrollTop)
            await page.waitFor(`${row(MR(106))} && document.querySelector('#masters tr[data-key^="review:"]') && ${m}.scrollHeight > ${m}.clientHeight + 50`, { what: 'the full board, taller than its pane' });
            await page.ev(`${m}.scrollTop = ${m}.scrollHeight`);
            const key = await page.ev(`(${last}.focus({ preventScroll: true }), ${last}.dataset.key)`);
            const before = await page.ev(`${m}.scrollTop`);
            assert.ok(before > 50, 'scrolled down');
            await page.key('Enter', 'Enter');
            await page.waitFor(`document.querySelector('#masters tr.detail')`, { what: 'the detail to open' });
            await page.ev(frames); // its scrollIntoView runs a frame after the draw
            assert.ok(await page.ev(`${m}.scrollTop`) >= before, 'opening the last row does not jump to the top');
            assert.equal(await page.ev(`document.activeElement?.dataset?.key ?? null`), key, 'the row keeps focus');
            await page.key('Enter', 'Enter');
            await page.waitFor(`!document.querySelector('#masters tr.detail')`, { what: 'the detail to close' });
            await page.ev(`${m}.scrollTop = ${m}.scrollHeight`);
            const at = await page.ev(`${m}.scrollTop`);
            await page.ev(`import('/list.js').then(l => l.renderBoard())`); // what a poll does when the list changed
            await page.ev(frames);
            assert.equal(await page.ev(`${m}.scrollTop`), at, 'a poll redraw keeps the position');
            assert.equal(await page.ev(`document.activeElement?.dataset?.key ?? null`), key, 'and the focused row');
        } finally {
            await page.cmd('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
        }
    },

    'work rows land in the right groups': async ({ page, open }) => {
        await open();
        await page.waitFor(`${row(MR(102))} && ${row(MR(106))}`, { what: 'the !102 row and the forge-seeded !106' });
        assert.deepEqual(await page.ev(groups), {
            // newest work first (MRs by creation, helpers by start; docs/row-states.md), then review requests, then the chats; the master's last reply asks for a decision
            'needs-you': ['agent-stopped', MR(104), MR(102), ...[MR(201), MR(202)].map(u => `review:${u}`), `asking:${IDS.master}`], // my own !102 review request is dropped; ready to merge needs you
            doing: [MR(105), MR(101), `starting:${IDS.worker}:7`], // placeholders after the item rows
            waiting: [MR(107), MR(106), MR(103)],
            done: ['agent-notes', MR(100)] // finished, merged and closed, in the Done slide-in
        });
        assert.deepEqual(await page.ev(`[...document.querySelectorAll('#masters .g-head')].map(h => h.textContent)`),
            ['Needs you · 6', 'Claude is working · 3', 'Waiting on others · 3']);
        assert.equal(await page.ev(`document.querySelector('#masters .done-btn').textContent`), 'Done 2 · finished, merged, closed ›');
        assert.match(await page.ev(`${row('agent-stopped')}.querySelector('.next').textContent`), /^Next: No output for \d+m — may still be working/);
        assert.equal(await page.ev(`${row('agent-stopped')}.querySelector('.act-btn').textContent`), 'Continue');
        assert.equal(await page.ev(`${row(`asking:${IDS.master}`)}.querySelector('b bdi').textContent`), 'Should I tag the release now or wait for QA?', 'the needs-you title is what the reply asks');
        assert.match(await page.ev(`${row(`asking:${IDS.master}`)}.querySelector('.next').textContent`), /^alpha · Login work · \w+( ago)?$/);
        assert.equal(await page.ev(`${row(MR(104))}.querySelector('.next').textContent`), "Next: Reply to Ann Reviewer's comment");
        assert.equal(await page.ev(`${row(MR(104))}.querySelector('.act-btn').textContent`), 'Fix & reply');
        assert.equal(await page.ev(`${row(MR(102))}.querySelector('.act-btn').textContent`), 'Merge');
        await page.waitFor(`!${row(MR(101))}.querySelector('.ms-tag')`, { what: 'no milestone tag while the pill has Sprint 12 picked' });
        assert.equal(await page.ev(`${row(MR(101))}.querySelector('a.chip').textContent`), '!101', 'an open MR shows no "open"');
    },

    'a row button (Fix & reply) updates its row and leaves the open chat and the saved binding alone': async ({ page, open, IDS }) => {
        await open({ 'chat:alpha': IDS.master });
        const btn = `${row(MR(104))}.querySelector('.act-btn')`; // Fix & reply
        await page.waitFor(`${btn}`, { what: 'the Fix & reply button' });
        const sid = await page.ev(`import('/chat.js').then(m => m.chatSession()?.id)`);
        await page.ev(`${btn}.click()`);
        await page.waitFor(`!${btn}`, { what: 'the row to turn into a sent one' });
        await new Promise(r => setTimeout(r, 1500));
        assert.equal(await page.ev(`import('/chat.js').then(m => m.chatSession()?.id)`), sid, 'the pane stays');
        assert.equal(await page.ev(`import('/core.js').then(m => !m.state.focus)`), true, 'nothing focused');
        assert.equal(await page.ev(`localStorage.getItem('chat:alpha')`), IDS.master, 'the binding stays');
    },

    'a row action already sent from elsewhere (a second device) is refused quietly: Already sent, one send': async ({ page, open }) => {
        await open();
        const btn = `${row('agent-stopped')}.querySelector('.act-btn')`, sends = () => page.posts.filter(p => p.url.includes('/api/send'));
        await page.waitFor(`${btn}`, { what: 'the Continue button' });
        const once = `once=${encodeURIComponent('agent-stopped')}`;
        // the server's guard (server/once.mjs) answers 409 + x-homebase-once to a repeat of the same row at the same state kind
        let taken = false;
        page.route = q => {
            if (!q.url.includes('/api/send')) {
                return null;
            }
            if (taken) {
                return { status: 409, body: 'Already sent', headers: { 'content-type': 'text/plain', 'x-homebase-once': '1' } };
            }
            taken = true;

            return { body: 'ok' };
        };
        await page.ev(`${btn}.click()`);
        await page.waitFor(`!${btn}`, { what: 'the row to turn into a sent one' });
        assert.ok(sends().every(p => p.url.includes(once)), 'the click carries the row key');
        // the mark is gone (another tab or device): the second click is refused by the server, quietly
        await page.ev(`sessionStorage.removeItem('sent'); location.reload()`);
        await page.waitFor(`${btn}`, { what: 'the button again' });
        await page.ev(`${btn}.click()`);
        await page.waitFor(`${btn}?.textContent.trim() === 'Sent to Claude'`, { what: 'Already sent on the button' });
        assert.equal(sends().length, 2);
        assert.equal(await page.ev(`document.querySelectorAll('#feed .bubble.err, #feed .outbox.error').length`), 0, 'no error bubble');
    },

    'review requested rows show the MR facts and open it in GitLab': async ({ page, open }) => {
        await open();
        await page.waitFor(`${row(`review:${MR(201)}`)}`, { what: 'the review-requested row' });
        const txt = await page.ev(`${row(`review:${MR(201)}`)}.textContent`);
        assert.match(txt, /Refactor the tax lookup.*!201.*acme\/alpha.*Ann Reviewer.*2h/);
        assert.ok(await page.ev(`!!${row(`review:${MR(201)}`)}.querySelector('.ci-success')`), 'pipeline shown');
        assert.match(await page.ev(`${row(`review:${MR(202)}`)}.textContent`), /draft/);
        await page.ev(`window.open = (u, t) => { window.__opened = [u, t]; }; ${row(`review:${MR(201)}`)}.click()`);
        assert.deepEqual(await page.ev(`window.__opened`), [MR(201), '_blank']);
        // never side-scrolls, also at phone width
        await page.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
        try {
            await page.click('#ptabs [data-pane="work"]');
            await page.waitFor(`document.scrollingElement.scrollWidth <= innerWidth && ${row(`review:${MR(201)}`)}.getBoundingClientRect().right <= innerWidth`, { what: 'no side-scroll at 390px' });
            if (process.env.HOMEBASE_SHOT) {
                writeFileSync(process.env.HOMEBASE_SHOT, Buffer.from((await page.cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
            }
        } finally {
            await page.click('#ptabs [data-pane="chat"]');
            await page.cmd('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
        }
    },

    'in All my projects each row names its project': async ({ page, open }) => {
        await open({ project: 'all' });
        await page.waitFor(`${row(MR(101))} && ${row('https://github.com/acme/beta/pull/7')}`, { what: 'alpha and beta rows' });
        assert.equal(await page.ev(`${row(MR(101))}.querySelector('.next .s-proj').textContent`), 'alpha');
        assert.equal(await page.ev(`${row('https://github.com/acme/beta/pull/7')}.querySelector('.next .s-proj').textContent`), 'beta');
        await open();
        assert.equal(await page.ev(`${row(MR(101))}.querySelector('.s-proj')`), null, 'not with one project picked');
    },

    'an open MR only the forge lists (never in a transcript) is a row bound to the project\'s newest session': async ({ page, open }) => {
        await open();
        await page.waitFor(`${row(MR(106))}`, { what: 'the forge-only !106 row' });
        assert.equal(await page.ev(`${row(MR(106))}.querySelector('.next').textContent`), 'Next: Waiting for review by Ann Reviewer');
    },

    'an MR only items.json remembers is a row, bound to its stored session': async ({ page, open }) => {
        await open();
        await page.waitFor(`${row(MR(107))}`, { what: 'the stored-only !107 row' });
        assert.equal(await page.ev(`${row(MR(107))}.querySelector('.next').textContent`), 'Next: Needs a reviewer');
    },

    'a gate subagent links through the turn that spawned it, so its approved MR has no Merge button': async ({ page, open }) => {
        await open();
        await page.waitFor(`document.querySelector('#masters .g-doing tr[data-key="${MR(105)}"]')`, { what: 'the !105 row in Doing' });
        assert.match(await page.ev(`${row(MR(105))}.querySelector('.next').textContent`), /^Now: running git( · for \d+m)?$/, 'what the agent does now');
        assert.equal(await page.ev(`${row(MR(105))}.querySelector('.act-btn')`), null, 'no Merge button');
    },

    'rows show the review gate badge, not CI or comment marks': async ({ page, open }) => {
        await open();
        await page.waitFor(`${row(MR(102))}?.querySelector('.gate-badge')`, { what: 'the gate badge on !102' });
        assert.equal(await page.ev(`${row(MR(102))}.querySelector('.gate-badge').className + ' ' + ${row(MR(102))}.querySelector('.gate-badge').textContent`), 'gate-badge gate-ready ✓ gate');
        assert.equal(await page.ev(`${row(MR(101))}.querySelector('.gate-badge')`), null, 'no gate where none ran');
        assert.equal(await page.ev(`${row(MR(101))}.querySelector('.ci-pill, .cm-badge')`), null, 'no CI or comment column on a row');
    },

    'a chat only the hook marker says is asking gets a Needs you row that opens it': async ({ page, open, homebase }) => {
        // worker's transcript shows an open turn and no question (the late-write case); only hooks/asking.mjs's marker knows.
        // The question names no MR, so it keeps a row of its own (one naming an open MR puts that MR's row in Needs you instead)
        const dir = join(homebase, 'asking'), file = join(dir, `${IDS.worker}.json`);
        mkdirSync(dir, { recursive: true });
        writeFileSync(file, JSON.stringify({ questions: [{ question: 'Merge it now?', options: ['Yes', 'No'] }], toolUseId: 'q1', at: new Date().toISOString() }));
        try {
            await open();
            const ask = row(`asking:${IDS.worker}`);
            await page.waitFor(`document.querySelector('#masters .g-needs-you tr[data-key="asking:${IDS.worker}"]')`, { what: 'the asking row in Needs you' });
            assert.equal(await page.ev(`${ask}.querySelector('b').textContent.split(' ').filter(Boolean).join(' ')`), 'Main chat Refactor the session store is asking');
            assert.equal(await page.ev(`${ask}.querySelector('.next').textContent`), 'Merge it now? · click to answer in the chat');
            assert.equal(await page.ev(`document.querySelector('#masters .g-needs-you .g-head').textContent`), 'Needs you · 7'); // with !102 ready to merge and the two review requests
            await page.click(`#masters tr[data-key="asking:${IDS.worker}"]`);
            await page.waitFor(`document.getElementById('status-text').textContent.startsWith('Claude is asking')`, { what: 'the chat status to say asking' });
            assert.equal(await page.ev(`document.getElementById('c-back').hidden`), false);
            await page.waitFor(`/Merge it now\\?/.test(document.getElementById('ask-q').textContent)`, { what: 'the question in the card' });
            assert.match(await page.ev('document.title'), /^\(\d+\) Homebase$/);
        } finally {
            rmSync(file, { force: true });
        }
    },

    'Open chat on a main chat\'s Needs you row opens that chat, with its helpers at work': async ({ page, open }) => {
        // the idle master (alpha) has a reply that wants a decision and a working helper chat (other) under it, as a review chat with its persona helpers
        await open({ chat: IDS.worker });
        await page.ev(`(() => { const f = window.fetch; window.fetch = async (u, o) => { const r = await f(u, o); if (!String(u).startsWith("/api/sessions")) return r; const j = await r.json();
            for (const s of j) {
                if (s.id === "${IDS.master}") Object.assign(s, { status: 'idle', asking: false, needsYou: true, needsText: 'Persona test: owner, admin is blocked from the settings page, which one first?' });
                if (s.id === "${IDS.other}") Object.assign(s, { parentId: "${IDS.master}", status: 'working', home: null, helper: { closed: false, tmux: 'cc-aaaaaaaa', driver: 'tmux' } });
            }
            return new Response(JSON.stringify(j), { headers: { 'content-type': 'application/json' } }); }; })()`);
        const mrow = row(`asking:${IDS.master}`);
        await page.waitFor(`${mrow}?.querySelector('.row-menu')`, { what: "the main chat's Needs you row with Open chat" });
        await page.ev(`import('/chat.js').then(m => m.selectChat('${IDS.other}', { by: 'click', focus: true }))`); // the pane on another chat: the helper's own
        await page.waitFor(`import('/chat.js').then(m => m.chatSession()?.id === '${IDS.other}')`, { what: 'the helper in the pane' });
        await page.openChat(mrow);
        await page.waitFor(`import('/chat.js').then(m => m.chatSession()?.id === '${IDS.master}')`, { what: 'that chat in the pane' });
    },

    'a working main chat shows in Doing with its Now line, opens its chat, and leaves when idle': async ({ page, open }) => {
        // the poll answers are patched: the idle master (alpha) works on a step for 2 minutes, until window.idle is set
        await open({ chat: IDS.worker });
        await page.ev(`(() => { window.t0 = Date.now(); const f = window.fetch; window.fetch = async (u, o) => { const r = await f(u, o); if (!String(u).startsWith("/api/sessions")) return r; const j = await r.json(); for (const s of j) if (s.id === "${IDS.master}" && !window.idle) { Object.assign(s, { status: 'working', asking: false, needsYou: false, needsText: null, step: null, topic: 'Where the move stands', now: 'Check the newest request', stepAt: window.t0 - 125_000, since: window.t0 - 300_000 }); } return new Response(JSON.stringify(j), { headers: { 'content-type': 'application/json' } }); }; })()`);
        const key = `working:${IDS.master}`;
        await page.waitFor(`document.querySelector('#masters .g-doing tr[data-key="${key}"]')`, { what: 'the main chat row in Doing' });
        assert.equal(await page.ev(`${row(key)}.querySelector('b').textContent.split(' ').filter(Boolean).join(' ')`), 'Main chat Login work', "the chat's own name, as the pane header shows it");
        assert.equal(await page.ev(`${row(key)}.querySelector('.next').textContent`), 'alpha · Now: Where the move stands · for 2m', 'the reply topic is what it does now');
        assert.equal(await page.ev(`!!document.querySelector('#masters tr[data-key="asking:${IDS.master}"]')`), false, 'working, so not in Needs you');
        await page.click(`#masters tr[data-key="${key}"]`);
        await page.waitFor(`!document.getElementById('c-back').hidden`, { what: 'the master chat to open with a way back' });
        await page.ev(`window.idle = true`);
        await page.waitFor(`!document.querySelector('tr[data-key="${key}"]')`, { what: 'the row to leave Doing once idle' });
    },

    'Done rows open in a slide-in, and Esc closes it': async ({ page, open }) => {
        await open();
        await page.waitFor(`document.querySelector('#masters .done-btn')`, { what: 'the Done button' });
        assert.equal(await page.ev(`${row('agent-notes')}.checkVisibility()`), false, 'its rows are hidden');
        await page.click('#masters .done-btn');
        await page.waitFor(`${row('agent-notes')}.checkVisibility()`, { what: 'the Done rows to show' });
        assert.equal(await page.ev(`document.querySelector('#masters dialog.slide-in[open]').getAttribute('aria-label')`), 'Done');
        await page.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await page.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await page.waitFor(`!${row('agent-notes')}.checkVisibility()`, { what: 'the slide-in closed' });
    },

    'Dismiss puts away a row without an MR on every device, until its helper works again': async ({ page, open, IDS, homebase, answerPosts }) => {
        const file = join(dirname(homebase), 'home', '.claude', 'projects', '-fx-alpha', IDS.master, 'subagents', 'agent-stopped.jsonl');
        const was = statSync(file).mtime, button = `${row('agent-stopped')}?.querySelector('.row-menu .dismiss-btn')`;
        await open();
        await page.waitFor(`${button} && ${row(MR(104))}`, { what: 'the stopped helper with its Dismiss button' });
        assert.deepEqual(await page.ev(`[...document.querySelectorAll('#masters .row-menu .dismiss-btn')].map(b => b.closest('tr').dataset.key)`), ['agent-stopped', 'agent-notes'],
            'only on the rows with no MR whose helper is not working: the stopped one and the finished one');
        assert.equal(await page.ev(`${button}.textContent`), 'Dismiss · handled elsewhere', "in the row's ⋮");
        try {
            page.route = q => (q.url.includes('/api/dismissed') ? null : answerPosts(q)); // this POST only writes the fixture's dismissed.json
            await page.clickOn(`${row('agent-stopped')}.querySelector('.row-menu summary')`);
            await page.clickOn(button);
            await page.waitFor(`!${row('agent-stopped')}`, { what: 'the row gone' });
            assert.equal(await page.ev(`import('/core.js').then(m => m.state.selected)`), null, 'dismissing does not open the row');
            assert.deepEqual(JSON.parse(readFileSync(join(homebase, 'dismissed.json'), 'utf8')).map(e => e[0]), ['agent-stopped']);
            await open(); // another load, as another device: the server leaves it out
            assert.deepEqual(await page.ev(`import('/core.js').then(m => m.api('/api/sessions')).then(r => r.json()).then(l => l.flatMap(s => s.items).filter(i => i.key === 'agent-stopped'))`), [], 'the server no longer lists it');
            await page.waitFor(`${row(MR(104))} && !${row('agent-stopped')}`, { what: 'the board without it after a reload' }); // the first draw may be the tab's cached list
            await sleep(2000); // and it stays away over the next polls
            assert.equal(await page.ev(`!!${row('agent-stopped')}`), false, 'still gone');
            utimesSync(file, new Date(), new Date()); // a new message resumed the helper: its transcript moves
            await page.waitFor(row('agent-stopped'), { what: 'the row back once its helper works again' });
        } finally {
            utimesSync(file, was, was);
        }
        await page.waitFor(button, { what: 'the helper stopped again, and its row staying' });
    },

    'Dismiss helper in a Needs you row\'s ⋮ closes that helper, with no confirm': async ({ page, open, IDS, answerPosts }) => {
        await open();
        await page.ev(`(() => { const f = window.fetch; window.fetch = async (u, o) => { const r = await f(u, o); if (!String(u).startsWith('/api/sessions')) return r; const j = await r.json(); for (const s of j) for (const i of s.items ?? []) if (i.key === 'agent-stopped') Object.assign(i, { helperSession: '${IDS.other}', helperClosed: false }); return new Response(JSON.stringify(j), { headers: { 'content-type': 'application/json' } }); }; })()`);
        const button = `document.querySelector('#masters .g-needs-you tr[data-key="agent-stopped"] .row-menu .close-helper-btn')`;
        await page.waitFor(button, { what: 'Dismiss helper in the Needs you row' });
        page.route = answerPosts;
        await page.clickOn(`document.querySelector('#masters .g-needs-you tr[data-key="agent-stopped"] .row-menu summary')`);
        await page.clickOn(button);
        for (let i = 0; i < 50 && !page.posts.some(p => p.url.includes('/api/helpers/stop')); i++) {
            await sleep(100);
        }
        assert.ok(page.posts.some(p => p.url.includes(`/api/helpers/stop?id=${IDS.other}`)), 'closed by its id');
    },

    'Dismiss in a stopped-mid-turn row\'s ⋮ puts the row away when no Claude runs for it, without opening the chat': async ({ page, open, IDS }) => {
        await open({ chat: IDS.worker });
        const died = `document.querySelector('#masters tr[data-key="died:${IDS.other}"]')`;
        await page.ev(`(() => { const f = window.fetch; window.fetch = async (u, o) => { const r = await f(u, o); if (!String(u).startsWith('/api/sessions')) return r; const list = await r.json(); for (const s of list) if (s.id === ${JSON.stringify(IDS.other)}) Object.assign(s, { died: true, status: 'idle', home: null }); return new Response(JSON.stringify(list), { status: 200 }); }; })()`);
        await page.waitFor(`!!${died}?.querySelector('.row-menu .dismiss-btn')`, { what: 'Dismiss in the died row\'s menu' });
        assert.equal(await page.ev(`!!${died}.querySelector('.row-menu .close-chat-btn')`), false, 'nothing to close: no Dismiss chat');
        await page.clickOn(`${died}.querySelector('.row-menu summary')`);
        await page.clickOn(`${died}.querySelector('.row-menu .dismiss-btn')`);
        await page.waitFor(`!${died}`, { what: 'the row gone' });
        assert.equal(await page.ev(`!!document.getElementById('feed')?.textContent.includes('The cache is fine')`), false, 'the died chat is not opened');
    },

    'Dismiss chat in a row\'s ⋮ closes its main chat after a confirm, a manual chat without one': async ({ page, open, answerPosts }) => {
        await open();
        // the row's chat runs (home: its tmux) and is quiet; manual flips per run
        await page.ev(`(() => { window.manualChat = false; window.asked = []; window.confirm = q => { window.asked.push(q); return window.confirmAnswer; }; const f = window.fetch; window.fetch = async (u, o) => { const r = await f(u, o); if (!String(u).startsWith('/api/sessions')) return r; const j = await r.json(); for (const s of j) if ((s.items ?? []).some(i => i.key === 'agent-stopped')) { Object.assign(s, { home: s.cwd, status: 'idle', asking: false, needsYou: false, parentId: undefined, helper: undefined, manual: window.manualChat }); for (const i of s.items) if (i.key === 'agent-stopped') i.helperSession = null; } return new Response(JSON.stringify(j), { headers: { 'content-type': 'application/json' } }); }; })()`);
        const button = `${row('agent-stopped')}?.querySelector('.row-menu .close-chat-btn')`;
        await page.waitFor(button, { what: 'Dismiss chat in the row\'s menu' });
        page.route = answerPosts;
        const closes = () => page.posts.filter(p => p.url.includes('/api/chats/close?id=')).length;
        const click = async () => {
            await page.clickOn(`${row('agent-stopped')}.querySelector('.row-menu summary')`);
            await page.clickOn(button);
        };
        await page.ev('window.confirmAnswer = false');
        await click();
        await sleep(300);
        assert.equal(await page.ev('window.asked.length'), 1, 'a main chat asks first');
        assert.equal(closes(), 0, 'declined: nothing closed');
        await page.ev('window.confirmAnswer = true');
        await click();
        for (let i = 0; i < 50 && !closes(); i++) {
            await sleep(100);
        }
        assert.equal(closes(), 1, 'confirmed: closed by its chat id');
        await page.ev('window.manualChat = true; window.asked = []');
        await sleep(3500); // the next sessions poll marks the chat manual
        await click();
        for (let i = 0; i < 50 && closes() < 2; i++) {
            await sleep(100);
        }
        assert.equal(closes(), 2, 'a manual chat closes');
        assert.equal(await page.ev('window.asked.length'), 0, 'without a confirm');
        page.route = null;
    },

    'a failed Dismiss shows an error and keeps the row; a row\'s state reason is its tooltip': async ({ page, open }) => {
        const button = `${row('agent-stopped')}?.querySelector('.row-menu .dismiss-btn')`;
        await open();
        await page.waitFor(button, { what: 'the Dismiss button' });
        assert.ok(await page.ev(`!!${row('agent-stopped')}.querySelector('small.next').title`), 'the next line carries the state reason');
        page.route = q => (q.url.includes('/api/dismissed') ? { status: 500, body: 'disk full', headers: { 'content-type': 'text/plain' } } : null);
        await page.clickOn(`${row('agent-stopped')}.querySelector('.row-menu summary')`);
        await page.clickOn(button);
        await page.waitFor(`document.getElementById('c-err').textContent.trim() !== ''`, { what: 'the error line' });
        assert.ok(await page.ev(`!!${row('agent-stopped')}`), 'the row stays');
        page.route = null;
    },

    'a failed Dismiss shows an error and keeps the row; a row\'s state reason is its tooltip': async ({ page, open }) => {
        const button = `${row('agent-stopped')}?.querySelector('.row-menu .dismiss-btn')`;
        await open();
        await page.waitFor(button, { what: 'the Dismiss button' });
        assert.ok(await page.ev(`!!${row('agent-stopped')}.querySelector('small.next').title`), 'the next line carries the state reason');
        page.route = q => (q.url.includes('/api/dismissed') ? { status: 500, body: 'disk full', headers: { 'content-type': 'text/plain' } } : null);
        await page.clickOn(`${row('agent-stopped')}.querySelector('.row-menu summary')`);
        await page.clickOn(button);
        await page.waitFor(`document.getElementById('c-err').textContent.trim() !== ''`, { what: 'the error line' });
        assert.ok(await page.ev(`!!${row('agent-stopped')}`), 'the row stays');
        page.route = null;
    },

    'Step in opens a helper\'s own messages in the chat pane, read-only; Back returns': async ({ page, open, IDS }) => {
        await open();
        await page.waitFor(`${row('agent-stopped')}?.querySelector('.row-menu')`, { what: 'the helper row with its menu' });
        await page.openChat(row('agent-stopped'));
        await page.waitFor(`document.getElementById('feed').textContent.includes('Find out why the auth test is flaky')`, { what: "the helper's own message in the feed" });
        assert.equal(await page.ev(`document.getElementById('c-focus').textContent`), 'Helper: Investigate flaky test');
        assert.match(await page.ev(`document.getElementById('c-back').textContent`), /^← Back to /);
        assert.ok(await page.ev(`document.getElementById('msg').hasAttribute('disabled')`), 'an in-process lookup is read-only');
        assert.equal(await page.ev(`location.hash`), `#chat=${IDS.master}&agent=agent-stopped`, 'deep link');
        await page.clickOn(`document.getElementById('c-back')`);
        await page.waitFor(`document.getElementById('c-back').hidden && !document.getElementById('feed').textContent.includes('Find out why the auth test is flaky') && location.hash === ''`, { what: 'the chat back' });
    },

    'Merge on an approved MR shows it queued at once, with no dialog, and puts it back with the error when the POST fails': async ({ page, open }) => {
        await open();
        const btn = `#masters tr[data-key="${MR(102)}"] .act-btn`, merges = () => page.posts.filter(p => p.url.includes('/api/queue'));
        await page.waitFor(`document.querySelector('${btn}')`, { what: 'the Merge button' });
        page.route = q => (q.url.includes('/api/queue') ? { status: 409, delay: 1500, body: 'The MR changed since you clicked Merge', headers: { 'content-type': 'text/plain' } } : null);
        await page.click(btn);
        await page.waitFor(`document.querySelector('${btn}')?.textContent === 'Unqueue'`, { what: 'the row queued before the POST answers' });
        assert.ok(await page.ev(`!document.querySelector('wa-dialog[open]')`), 'no confirm dialog');
        assert.equal(merges().length, 1);
        await page.waitFor(`document.querySelector('${btn}')?.textContent === 'Merge'`, { what: 'the row back after the error' });
        await page.waitFor(`document.getElementById('c-err').textContent.includes('changed since')`, { what: 'the error line' });
        page.route = null;
    }
};

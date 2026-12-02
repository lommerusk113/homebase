import assert from 'node:assert/strict';
import { sleep } from './cdp.mjs';

// Work helpers in their own chats (server/helpers.mjs). The list is patched so `other` (an alpha chat) is a helper of the
// master: the server's side of that (nestHelpers) is unit-tested in tests/unit/work-helpers.mjs.
const KEY = 'helper-row';
const row = `document.querySelector('#masters tr[data-key="${KEY}"]')`;
const back = `document.getElementById('c-back')`;

// every /api/sessions answer from now on: `other` is the master's helper, with a row nested under the master
const asHelper = (IDS, closed, driver = 'tmux') => `(() => { const f = window.fetch; window.fetch = async (u, o) => {
    const r = await f(u, o);
    if (!String(u).startsWith('/api/sessions')) return r;
    const j = await r.json(), m = j.find(s => s.id === '${IDS.master}'), h = j.find(s => s.id === '${IDS.other}');
    Object.assign(h, { parentId: m.id, helper: { closed: ${JSON.stringify(closed)}, tmux: 'cc-aaaaaaaa', driver: '${driver}' } });
    const base = m.items.find(i => i.agentId === 'agent-run');
    m.items.push({ ...base, key: '${KEY}', pr: null, prState: null, title: 'Tidy the cache', agentId: h.id, agentDescription: 'Tidy the cache',
        agentStatus: ${closed ? "'done'" : "'running'"}, helperSession: h.id, helperClosed: ${!!closed}, helperDriver: '${driver}', action: null, gate: null });
    return new Response(JSON.stringify(j), { headers: { 'content-type': 'application/json' } });
}; })()`;

export default {
    'a stream helper has no tmux to attach to: Stop points to homebase helper tmux': async ({ page, open, IDS }) => {
        await open();
        await page.ev(asHelper(IDS, null, 'stream'));
        await page.waitFor(`${row}?.querySelector('.stop-btn')`, { what: "the helper's row with Stop" });
        assert.equal(await page.ev(`${row}.querySelector('.stop-btn .cs-ask').title`), 'Stop this helper · homebase helper tmux aaaaaaaa');
    },

    'a helper in its own chat nests under its parent, steps in with Back to the parent, and stops after a confirm': async ({ page, open, IDS }) => {
        await open();
        await page.ev(asHelper(IDS, null));
        await page.waitFor(`${row}?.querySelector('.stop-btn')`, { what: "the helper's row with Stop" });
        assert.equal(await page.ev(`${row}.querySelector('.stop-btn .cs-ask').title`), 'Stop this helper · tmux attach -t cc-aaaaaaaa');
        assert.equal(await page.ev(`!!document.querySelector('#masters tr[data-key="working:${IDS.other}"], #masters tr[data-key="asking:${IDS.other}"]')`), false, 'no chat row of its own');

        // Stop asks first: Cancel sends nothing; Stop sends the stop
        await page.clickOn(`${row}.querySelector('.stop-btn .cs-ask')`);
        assert.equal(await page.ev(`${row}.querySelector('.stop-btn .cs-q').textContent`), 'Stop helper?');
        await page.clickOn(`${row}.querySelector('.stop-btn .cs-cancel')`);
        assert.ok(!page.posts.some(p => p.url.includes('/api/helpers/stop')), 'cancelled: not stopped');
        await page.clickOn(`${row}.querySelector('.stop-btn .cs-ask')`);
        await page.clickOn(`${row}.querySelector('.stop-btn .cs-stop')`);
        for (let i = 0; i < 50 && !page.posts.some(p => p.url.includes('/api/helpers/stop')); i++) {
            await sleep(100);
        }
        assert.ok(page.posts.some(p => p.url.includes(`/api/helpers/stop?id=${IDS.other}`)), 'stopped by its id');

        // step in: the helper's own chat, Back returns to the parent (the main chat here, so the focus ends)
        await page.clickOn(`${row}.querySelector('wa-button.step-in')`);
        await page.waitFor(`import('/core.js').then(m => m.state.focus === '${IDS.other}') && !${back}.hidden`, { what: "the helper's chat in the pane" });
        assert.ok((await page.ev(`document.getElementById('c-name').textContent`)).startsWith('Helper · '));
        assert.notEqual(await page.ev(`${back}.textContent`), '← Back to main');
        assert.equal(await page.ev(`document.getElementById('msg').disabled`), false, 'an open helper takes messages');
        await page.click('#c-back');
        await page.waitFor(`import('/core.js').then(m => m.state.focus === null) && ${back}.hidden`, { what: 'the parent back' });
    },

    'a closed helper stays under its parent, read-only, with Re-open instead of Stop': async ({ page, open, IDS }) => {
        const note = 'Closed — Re-open it from its row to continue on branch helper/tidy';
        await open();
        await page.ev(asHelper(IDS, note));
        await page.waitFor(`${row}?.querySelector('wa-button.step-in')`, { what: "the closed helper's row" });
        assert.equal(await page.ev(`!!${row}.querySelector('.stop-btn')`), false, 'no Stop once closed');
        await page.clickOn(`${row}.querySelector('.reopen-btn')`);
        for (let i = 0; i < 50 && !page.posts.some(p => p.url.includes('/api/helpers/reopen')); i++) {
            await sleep(100);
        }
        assert.ok(page.posts.some(p => p.url.includes(`/api/helpers/reopen?id=${IDS.other}`)), 'Re-open posts its id');
        await page.clickOn(`${row}.querySelector('wa-button.step-in')`);
        await page.waitFor(`document.getElementById('msg').getAttribute('placeholder') === ${JSON.stringify(note)}`, { what: "the composer's closed note" });
        assert.equal(await page.ev(`document.getElementById('msg').disabled`), true);
    },

    'a helper that is asking has a Needs you row that steps into the helper chat, not the parent': async ({ page, open, IDS }) => {
        await open();
        await page.ev(asHelper(IDS, null));
        await page.ev(`(() => { const f = window.fetch; window.fetch = async (u, o) => {
            const r = await f(u, o);
            if (!String(u).startsWith('/api/sessions')) return r;
            const j = await r.json();
            Object.assign(j.find(s => s.id === '${IDS.other}'), { asking: true, question: 'Which option?' });
            return new Response(JSON.stringify(j), { headers: { 'content-type': 'application/json' } });
        }; })()`);
        const ask = `document.querySelector('#masters tr[data-key="asking:${IDS.other}"]')`;
        await page.waitFor(`!!${ask}`, { what: "the asking helper's Needs you row" });
        await page.clickOn(ask);
        await page.waitFor(`import('/core.js').then(m => m.state.focus === '${IDS.other}')`, { what: "the helper's chat, not the parent" });
    },

    'the Chats slide-in lists the main chat with its helper under it, and a helper row opens that helper': async ({ page, open, IDS }) => {
        await open();
        await page.ev(asHelper(IDS, null));
        await page.waitFor(`${row}?.querySelector('.stop-btn')`, { what: "the helper's row" });
        const item = id => `document.querySelector('#chats-host .cl-row[data-chat="${id}"]')`;
        await page.click('#c-chats');
        await page.waitFor(`${item(IDS.master)}?.checkVisibility() && ${item(IDS.other)}`, { what: 'the Chats slide-in with both chats' });
        assert.deepEqual(await page.ev(`[...document.querySelectorAll('#chats-host .cl-row')].slice(0, 2).map(b => [b.dataset.chat, b.querySelector('.chat-tag').textContent, b.classList.contains('nested')])`),
            [[IDS.master, 'Main chat', false], [IDS.other, 'Helper', true]], 'the main chat first, its helper nested under it');
        await page.clickOn(item(IDS.other));
        await page.waitFor(`import('/core.js').then(m => m.state.focus === '${IDS.other}') && !${item(IDS.other)}.checkVisibility()`, { what: 'the helper open and the slide-in closed' });
    }
};

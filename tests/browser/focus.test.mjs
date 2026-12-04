import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';

const row = id => `#masters tr[data-key="asking:${id}"]`;
const back = `document.getElementById('c-back')`;
const title = `document.getElementById('msg').getAttribute('placeholder').replace(/^Message (.*)…$/, '$1')`;
const focus = `document.getElementById('c-focus')`;

export default {
    "another chat's needs-you stays out of the pane until clicked; another click switches; Main chat returns": async ({ page, open, IDS }) => {
        await open({ project: 'all', chat: IDS.worker });
        await page.waitFor(`document.querySelector('${row(IDS.master)}') && document.querySelector('${row(IDS.asker)}')`, { what: 'both needs-you rows' });
        assert.equal(await page.ev(`${back}.hidden && ${focus}.hidden`), true, 'no back button or context on the main chat');
        assert.equal(await page.ev(`document.getElementById('ask').hidden && document.getElementById('wait').hidden`), true, 'no foreign question in the pane');
        assert.equal(await page.ev(title), 'main chat');

        await page.click(row(IDS.asker));
        await page.waitFor(`!document.getElementById('ask').hidden && /Which database/.test(document.getElementById('ask-q').textContent)`, { what: "the asker's question" });
        assert.equal(await page.ev(`${back}.textContent`), '← Back to main');
        assert.equal(await page.ev(`${back}.hidden`), false);
        await page.waitFor(`document.querySelectorAll('#ask-opts .c-opt').length >= 2`, { what: 'its answer buttons' });
        assert.equal(await page.ev(`localStorage.getItem('chat')`), IDS.worker, 'the main chat stays bound');
        await page.waitFor(`!${focus}.hidden && ${focus}.textContent.includes('Add SQLite support')`, { what: 'the context block with the chat title' });
        if (process.env.NEEDS_SHOT) {
            writeFileSync(process.env.NEEDS_SHOT, Buffer.from((await page.cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
        }

        await page.click(row(IDS.master));
        await page.waitFor(`document.getElementById('ask').hidden && document.getElementById('feed').textContent.includes('tag the release')`, { what: "the master's own question replacing the asker's" });
        await page.waitFor(`${focus}.textContent.includes('tag the release now or wait for QA')`, { what: "the master's last reply TLDR in the context" });
        assert.equal(await page.ev(`${back}.hidden`), false);

        await page.click('#c-back');
        await page.waitFor(`${back}.hidden && ${focus}.hidden && ${title} === 'main chat' && document.getElementById('wait').hidden`, { what: 'the main chat back' });
    },

    "clicking the main chat's own Needs you row takes you to its question, though the pane already shows that chat": async ({ page, open, IDS }) => {
        await open();
        await page.waitFor(`document.querySelector('${row(IDS.master)}') && document.querySelector('#feed .bubble.needs')`, { what: "the main chat's row and its question" });
        await page.ev(`document.activeElement.blur(), document.getElementById('feed').scrollTop = 0`);
        await page.click(row(IDS.master));
        await page.waitFor(`(() => { const a = document.activeElement, f = document.getElementById('feed').getBoundingClientRect(), r = a.getBoundingClientRect();
            return (a.id === 'wait' || a.closest('#wait') || a.matches('.bubble.needs')) && r.top < f.bottom && r.bottom > f.top; })()`, { what: 'the question focused and in view' });
    },

    'the pane header names the chat, with the way back, an accent, the placeholder and the open row marked': async ({ page, open, IDS }) => {
        const name = `document.getElementById('c-name').textContent`, msg = `document.getElementById('msg').getAttribute('placeholder')`;
        await open({ project: 'all', chat: IDS.worker });
        await page.waitFor(`document.querySelector('${row(IDS.asker)}')`, { what: 'the asking row' });
        assert.match(await page.ev(name), /^Main chat( · .+)?$/);
        assert.equal(await page.ev(msg), 'Message main chat…');
        assert.equal(await page.ev(`document.getElementById('chat').classList.contains('off-main')`), false);
        await page.click(row(IDS.asker));
        await page.waitFor(`${name} === 'Add SQLite support' && ${msg} === 'Message Add SQLite support…'`, { what: "the focused chat's name in header and placeholder" });
        assert.equal(await page.ev(`${back}.hidden`), false);
        assert.equal(await page.ev(`${back}.textContent`), '← Back to main');
        assert.equal(await page.ev(`parseFloat(getComputedStyle(document.getElementById('chat')).borderLeftWidth)`), 3, 'accent border');
        assert.equal(await page.ev(`document.querySelector('${row(IDS.asker)}').classList.contains('viewing')`), true);
        assert.equal(await page.ev(`document.querySelector('${row(IDS.master)}').classList.contains('viewing')`), false);
        await page.click('#c-back');
        await page.waitFor(`${name}.startsWith('Main chat') && ${msg} === 'Message main chat…' && !document.querySelector('${row(IDS.asker)}').classList.contains('viewing')`, { what: 'the main chat header back' });
    },

    'a helper is named in the header, and switching project leaves it': async ({ page, open, IDS, answerPosts }) => {
        await open({ project: 'all', chat: IDS.worker });
        page.route = q => (q.url.includes('/api/agent-feed') ? { body: JSON.stringify({ items: [], working: false, asking: null }), headers: { 'content-type': 'application/json' } } : answerPosts(q));
        await page.waitFor(`document.querySelector('${row(IDS.asker)}')`, { what: 'the row' });
        await page.ev(`import('/chat.js').then(m => m.selectChat(${JSON.stringify(IDS.asker)}, { by: 'click', focus: true, helper: { id: 'agent-x', description: 'Port the header' } }))`);
        await page.waitFor(`document.getElementById('c-name').textContent === 'Helper · Port the header'`, { what: 'the helper in the header' });
        assert.match(await page.ev(`${back}.textContent`), /^← Back to /);
        await page.ev(`import('/app.js').catch(() => {}); import('/core.js').then(m => m.hooks.setProject('alpha'))`);
        await page.waitFor(`document.getElementById('c-name').textContent.startsWith('Main chat')`, { what: 'the main chat after the project switch' });
        assert.equal(await page.ev(`import('/core.js').then(m => m.state.helper)`), null);
    },

    'a helper whose feed is gone says so in place: the pane stays, the page does not read as offline': async ({ page, open, IDS }) => {
        await open({ project: 'all', chat: IDS.worker });
        await page.waitFor(`document.querySelector('${row(IDS.asker)}')`, { what: 'the row' });
        await page.ev(`import('/chat.js').then(m => m.selectChat(${JSON.stringify(IDS.asker)}, { by: 'click', focus: true, helper: { id: 'agent-gone', description: 'Gone helper' } }))`); // no such helper: 404
        await page.waitFor(`document.getElementById('feed').textContent.includes('This helper’s conversation is gone')`, { what: 'the notice in the feed' });
        assert.equal(await page.ev(`import('/core.js').then(m => m.state.helper?.id === 'agent-gone' && m.state.focus === ${JSON.stringify(IDS.asker)})`), true, 'still on the helper');
        for (let i = 0; i < 4; i++) {
            assert.equal(await page.ev(`document.body.classList.contains('disconnected')`), false, 'not offline');
            await new Promise(r => setTimeout(r, 400));
        }
    },

    'a poll that does not list the bound chat leaves the pane on it, and saves nothing': async ({ page, open, IDS, answerPosts }) => {
        await open({ 'chat:alpha': IDS.master });
        await page.waitFor(`document.getElementById('feed').textContent.includes('tag the release')`, { what: 'the bound chat' });
        const short = JSON.stringify((await page.ev(`import('/core.js').then(m => m.api('/api/sessions')).then(r => r.json())`)).filter(s => s.id !== IDS.master));
        page.route = q => (q.url.includes('/api/sessions') ? { body: short, headers: { 'content-type': 'application/json' } } : answerPosts(q));
        await page.waitFor(`import('/core.js').then(m => !m.state.sessions.some(s => s.id === ${JSON.stringify(IDS.master)}))`, { what: 'a poll without the bound chat' });
        await new Promise(r => setTimeout(r, 3500)); // a chat refresh has run since
        assert.match(await page.ev(`document.getElementById('feed').textContent`), /tag the release/, 'the pane stays on the bound chat');
        assert.equal(await page.ev(`localStorage.getItem('chat:alpha')`), IDS.master, 'the binding is not rewritten');
    },

    'a reload without a saved binding shows a chat but saves none': async ({ page, open }) => {
        await open({ 'chat:alpha': null });
        await page.waitFor(`document.getElementById('feed').textContent.length > 0 && document.getElementById('c-name').textContent.startsWith('Main chat')`, { what: 'a chat shown' });
        await new Promise(r => setTimeout(r, 3500));
        assert.equal(await page.ev(`localStorage.getItem('chat:alpha')`), null, 'a shown fallback is not saved');
    },

    'a chat with a pending question shows Needs you on its row, and the row opens the question in that chat': async ({ page, open, IDS }) => {
        await open({ project: 'all', chat: IDS.worker });
        await page.waitFor(`document.querySelector('${row(IDS.asker)}')`, { what: 'the asking row' });
        assert.equal(await page.ev(`getComputedStyle(document.querySelector('${row(IDS.asker)} .needs-you-mark'), '::after').content`), '"Needs you"');
        await page.click(row(IDS.asker));
        await page.waitFor(`!document.getElementById('ask').hidden && /Which database/.test(document.getElementById('ask-q').textContent)`, { what: 'the question card in that chat' });
        assert.equal(await page.ev(`${back}.hidden`), false);
    },

    'a chat row\'s menu has Open chat, and it opens that chat': async ({ page, open, IDS }) => {
        await open({ project: 'all', chat: IDS.worker });
        const asker = `document.querySelector('${row(IDS.asker)}')`;
        await page.waitFor(`${asker}?.querySelector('.row-menu')`, { what: 'the menu on the asking row' });
        await page.openChat(asker);
        await page.waitFor(`!document.getElementById('ask').hidden && /Which database/.test(document.getElementById('ask-q').textContent)`, { what: "that chat's question" });
    },

    'Esc returns to the main chat': async ({ page, open, IDS }) => {
        await open({ project: 'all', chat: IDS.worker });
        await page.waitFor(`document.querySelector('${row(IDS.asker)}')`, { what: 'the row' });
        await page.click(row(IDS.asker));
        await page.waitFor(`!${back}.hidden`, { what: 'the back button' });
        await page.ev(`document.activeElement?.blur()`);
        await page.key('Escape');
        await page.waitFor(`${back}.hidden`, { what: 'the main chat' });
    },

    'after an answer the pane stays in that chat until the user leaves': async ({ page, open, IDS }) => {
        await open({ project: 'alpha', chat: IDS.worker }); // only the master waits in alpha
        await page.waitFor(`document.querySelector('${row(IDS.master)}')`, { what: 'the row' });
        await page.click(row(IDS.master));
        await page.waitFor(`!${back}.hidden`, { what: 'the back button' });
        await page.ev(`import('/chat.js').then(m => m.sendText(${JSON.stringify(IDS.master)}, 'Yes, tag it'))`);
        await new Promise(r => setTimeout(r, 2500)); // past the old 1.5s automatic return
        assert.equal(await page.ev(`${back}.hidden`), false, 'still in the chat after the send');
        assert.equal(await page.ev(`document.getElementById('c-next').hidden`), true);
        await page.click('#c-back');
        await page.waitFor(`${back}.hidden`, { what: 'the main chat, by the user' });
    },

    'after an answer with another needs-you waiting, a Next link replaces the return': async ({ page, open, IDS }) => {
        await open({ project: 'all', chat: IDS.worker });
        await page.waitFor(`document.querySelector('${row(IDS.master)}') && document.querySelector('${row(IDS.asker)}')`, { what: 'both rows' });
        await page.click(row(IDS.master));
        await page.waitFor(`!${back}.hidden`, { what: 'the back button' });
        await page.ev(`import('/chat.js').then(m => m.sendText(${JSON.stringify(IDS.master)}, 'Yes, tag it'))`);
        await page.waitFor(`!document.getElementById('c-next').hidden && /^Next: .* →$/.test(document.getElementById('c-next').textContent)`, { what: 'the Next link', timeout: 5000 });
        assert.equal(await page.ev(`${back}.hidden`), false, 'no jump back');
        await page.click('#c-next');
        await page.waitFor(`!document.getElementById('ask').hidden && /Which database/.test(document.getElementById('ask-q').textContent) && document.getElementById('c-next').hidden`, { what: "the asker's question" });
    },

    "a focused chat that was /clear'ed shows its successor, like the main chat does": async ({ page, open, IDS, homebase }) => {
        // the registry shows `other` live in an alpha chat's cc-<id8> tmux, so the server links it as that chat's /clear successor
        const reg = join(dirname(homebase), 'home', '.claude', 'sessions');
        mkdirSync(reg, { recursive: true });
        writeFileSync(join(reg, `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: IDS.other, cwd: '/', tmux: 'cc-aaaaaaaa:@0.%0' }));
        try {
            await open({ project: 'all', chat: IDS.asker });
            const from = `import('/core.js').then(m => m.state.sessions.find(s => s.id === ${JSON.stringify(IDS.other)})?.clearedFrom)`;
            await page.waitFor(from, { what: 'the clear link' });
            await page.ev(`${from}.then(id => import('/chat.js').then(m => m.selectChat(id, { by: 'click', focus: true })))`);
            await page.waitFor(`import('/chat.js').then(m => m.chatSession()?.id === ${JSON.stringify(IDS.other)})`, { what: 'the successor in the pane' });
            assert.equal(await page.ev(`${back}.hidden`), false, 'still a focused chat, with the way back');
        } finally {
            rmSync(reg, { recursive: true, force: true });
        }
    }
};

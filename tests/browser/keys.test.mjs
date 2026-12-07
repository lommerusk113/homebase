import assert from 'node:assert/strict';
import { sleep } from './cdp.mjs';

const focused = `(document.activeElement?.dataset?.key ?? null)`;
const visibleKeys = `[...document.querySelectorAll('#masters tr[data-key]')].filter(r => r.checkVisibility()).map(r => r.dataset.key)`;

export default {
    'a chat waiting on you gets a Needs you row, and Enter on it chats with that session': async ({ page, open, IDS }) => {
        await open({ chat: IDS.worker });
        const row = `document.querySelector('#masters .g-needs-you tr[data-key="asking:${IDS.master}"]')`;
        await page.waitFor(`${row}?.textContent.includes('Should I tag the release')`, { what: 'the needs-you row' });
        assert.match(await page.ev(`document.title`), /^\(\d+\) Homebase$/);
        await page.ev(`${row}.focus()`);
        await page.key('Enter', 'Enter');
        await page.waitFor(`!document.getElementById('c-back').hidden && !document.getElementById('c-focus').hidden`, { what: 'the chat pane to show the master with a way back' });
        assert.equal(await page.ev(`localStorage.getItem('chat')`), IDS.worker, 'the main chat stays bound');
    },

    'n jumps to the first chat waiting on you, from any tab': async ({ page, open, IDS }) => {
        await open({ tab: 'issues' });
        await page.ev(`document.activeElement?.blur()`);
        await page.waitFor(`document.querySelector('#masters tr[data-key="asking:${IDS.master}"]')`, { what: 'the needs-you row' });
        await page.key('n');
        assert.equal(await page.ev(`localStorage.getItem('tab')`), 'work');
        assert.equal(await page.ev(focused), `asking:${IDS.master}`);
    },

    'a digit answers the numbered option of the question open in the chat, and is typed in the composer': async ({ page, open, IDS }) => {
        await open();
        await page.waitFor(`document.querySelectorAll('#feed .replies wa-button').length === 3`, { what: 'the numbered options' });
        await page.ev(`document.activeElement?.blur()`);
        await page.key('3', 'Digit3');
        await page.waitFor(`[...document.querySelectorAll('#feed .answer')].some(a => a.textContent.includes('You: No'))`, { what: 'the answer tag' });
        assert.deepEqual(page.posts.map(p => [new URL(p.url).pathname + new URL(p.url).search, p.body]), [[`/api/send?id=${IDS.master}`, 'No']]);
        assert.equal(await page.ev(`localStorage.getItem('tab')`), 'work', 'the view did not change');
        await page.click('#msg');
        await page.key('2', 'Digit2');
        assert.equal(await page.ev(`document.getElementById('msg').value`), '2');
        assert.equal(page.posts.length, 1, 'typed, not sent');
    },

    'Enter on a waiting row puts focus on its question, never on an option: a second Enter sends nothing, Tab reaches the options': async ({ page, open, IDS }) => {
        await open({ chat: IDS.worker });
        const row = `document.querySelector('#masters tr[data-key="asking:${IDS.master}"]')`;
        await page.waitFor(row, { what: 'the needs-you row' });
        await page.ev(`${row}.focus()`);
        await page.key('Enter', 'Enter');
        await page.waitFor(`document.activeElement?.querySelector('wa-button.c-opt')`, { what: 'focus on the question' });
        await page.key('Enter', 'Enter');
        await sleep(300);
        assert.deepEqual(page.posts.filter(p => p.url.includes('/api/send')), [], 'Enter, Enter sends nothing');
        await page.key('Tab', 'Tab');
        await page.waitFor(`document.activeElement?.closest('wa-button.c-opt, .c-note, .bubble')`, { what: 'Tab to stay in the question' });
        const label = await page.ev(`document.querySelector('wa-button.c-opt').firstChild.textContent`);
        await page.key('1', 'Digit1');
        for (let i = 0; i < 20 && !page.posts.length; i++) {
            await sleep(100);
        }
        assert.deepEqual(page.posts.map(p => p.body), [label], 'a digit still answers');
    },

    'Enter, Enter on a board row of the session that asks sends nothing': async ({ page, open }) => {
        await open({}, { stopped: true }); // the unrelated row: the stopped helper the server no longer lists
        await page.waitFor(`document.querySelectorAll('#feed .replies wa-button').length === 3`, { what: 'the numbered options' });
        const row = `[...document.querySelectorAll('#masters tr[data-key]')].find(r => r.textContent.includes('Investigate flaky test'))`;
        await page.waitFor(row, { what: 'the unrelated row' });
        await page.ev(`${row}.focus()`);
        await page.key('Enter', 'Enter');
        await sleep(400);
        assert.ok(!await page.ev(`!!document.activeElement?.closest('wa-button.c-opt')`), 'focus is not on an option');
        await page.key('Enter', 'Enter');
        await sleep(300);
        assert.deepEqual(page.posts.filter(p => p.url.includes('/api/send')), [], 'nothing sent');
    },

    'with single-character shortcuts switched off in the ? overlay, n and a digit do nothing; switched on again they work': async ({ page, open, IDS }) => {
        await open();
        await page.waitFor(`document.querySelectorAll('#feed .replies wa-button').length === 3 && document.querySelector('#masters tr[data-key="asking:${IDS.master}"]')`, { what: 'the question and its row' });
        await page.ev(`document.activeElement?.blur()`);
        await page.key('?', 'Slash');
        await page.waitFor(`document.querySelector('wa-dialog .keys-toggle input')?.checkVisibility()`, { what: 'the switch' });
        await page.ev(`document.querySelector('wa-dialog .keys-toggle input').click()`);
        await page.key('Escape', 'Escape');
        await page.waitFor(`!document.querySelector('wa-dialog .keys-help')`, { what: 'the help to close' });
        await page.ev(`document.activeElement?.blur()`);
        await page.key('n');
        await page.key('3', 'Digit3');
        await sleep(300);
        assert.equal(await page.ev(focused), null, 'n moved nothing');
        assert.deepEqual(page.posts.filter(p => p.url.includes('/api/send')), [], 'the digit answered nothing');
        await page.ev(`localStorage.setItem('keys', 'on')`);
        await page.key('n');
        assert.equal(await page.ev(focused), `asking:${IDS.master}`);
    },

    'n steps through every chat waiting on you and starts over': async ({ page, open, IDS }) => {
        await open({ project: 'all', chat: IDS.worker });
        await page.waitFor(`document.querySelectorAll('#masters tr[data-key^="asking:"]').length >= 2`, { what: 'two waiting chats' });
        const waiting = await page.ev(`[...document.querySelectorAll('#masters tr[data-key^="asking:"]')].map(r => r.dataset.key)`);
        await page.ev(`document.activeElement?.blur()`);
        const seen = [];
        for (let i = 0; i <= waiting.length; i++) {
            await page.key('n');
            seen.push(await page.ev(focused));
        }
        assert.deepEqual(seen, [...waiting, waiting[0]]);
    },

    'closing help, the changes panel or a row action puts focus back on the row, also when the board was redrawn meanwhile': async ({ page, open }) => {
        await open({}, { stopped: true }); // its Continue is a plain send, which asks in a dialog (a merge or a helper's button asks itself)
        const redraw = `import('/list.js').then(m => (m.renderBoard(), true))`;
        const key = await page.waitFor(`document.querySelector('#masters tr[data-key="agent-stopped"] .act-btn')?.closest('tr').dataset.key`, { what: 'a row with a Continue action' });
        await page.ev(`document.querySelector('#masters tr[data-key="${key}"]').focus()`);
        await page.key('?', 'Slash');
        await page.waitFor(`document.querySelector('wa-dialog .keys-help')?.checkVisibility()`, { what: 'the help' });
        await page.ev(redraw);
        await page.key('Escape');
        await page.waitFor(`${focused} === ${JSON.stringify(key)}`, { what: 'focus back on the row after help' });
        await page.key('d');
        await page.waitFor(`document.querySelector('.dv')`, { what: 'the changes panel' });
        await page.ev(redraw);
        await page.key('Escape');
        await page.waitFor(`!document.querySelector('.dv') && ${focused} === ${JSON.stringify(key)}`, { what: 'focus back on the row after the changes panel' });
        await page.key('a');
        await page.waitFor(`document.querySelector('wa-dialog .keys-msg')?.checkVisibility()`, { what: 'the confirm dialog' });
        await page.clickOn(`document.querySelector('wa-dialog:has(.keys-msg) wa-button[variant="brand"]')`);
        await page.waitFor(`!document.querySelector('wa-dialog .keys-msg') && ${focused} === ${JSON.stringify(key)}`, { what: 'focus back on the row after its action' });
    },

    '] and [ go round the projects with All my projects as one stop': async ({ page, open }) => {
        await open({ project: 'gamma' });
        await page.ev(`document.activeElement?.blur()`);
        const project = `localStorage.getItem('project')`;
        await page.key(']', 'BracketRight');
        await page.waitFor(`${project} === 'all'`, { what: 'All after the last project', timeout: 3000 });
        await page.key(']', 'BracketRight');
        await page.waitFor(`${project} === 'alpha'`, { what: 'the first project after All', timeout: 3000 });
        await page.key('[', 'BracketLeft');
        await page.waitFor(`${project} === 'all'`, { what: 'All before the first project', timeout: 3000 });
    },

    'the bell says so when the browser blocks notifications': async ({ page, open, base }) => {
        await page.cmd('Browser.setPermission', { permission: { name: 'notifications' }, setting: 'denied', origin: base });
        try {
            await open();
            await page.click('#settings-btn');
            await page.waitFor(`document.querySelector('dialog.slide-in[aria-label="Settings"]')?.open`, { what: 'Settings' });
            await page.click('#bell');
            await page.waitFor(`document.querySelector('wa-tooltip[for="' + document.getElementById('bell').id + '"]')?.open`, { what: 'the note beside the bell', timeout: 3000 });
            assert.equal(await page.ev(`document.getElementById('bell').getAttribute('aria-pressed')`), 'false');
        } finally {
            await page.cmd('Browser.resetPermissions');
        }
    },

    'the milestone modal: 2 opens it, 1 or Esc closes it, t swaps, and the Work view is always the board': async ({ page, open, IDS }) => {
        const modal = `(() => { const d = document.querySelector('dialog.slide-in[aria-label="Milestone issues"]'); return { open: d.open, issues: !document.getElementById('issues').hidden && d.contains(document.getElementById('issues')), work: !document.getElementById('masters').hidden }; })()`;
        const on = o => ({ open: o, issues: o, work: true });
        await open({ chat: IDS.worker }); // a chat with no question open: the digits are the views'
        assert.equal(await page.ev(`document.getElementById('tabs')`), null, 'no Work | Issues switch on wide windows');
        assert.deepEqual(await page.ev(modal), on(false));
        await page.key('2', 'Digit2');
        await page.waitFor(`document.querySelector('dialog.slide-in[aria-label="Milestone issues"]').open`, { what: 'the modal' });
        assert.deepEqual(await page.ev(modal), on(true), '2');
        await page.waitFor(`document.querySelector('#issues .card')`, { what: 'the issue cards in the modal' });
        await page.key('Escape', 'Escape');
        await page.waitFor(`!document.querySelector('dialog.slide-in[aria-label="Milestone issues"]').open`, { what: 'Esc closes it' });
        assert.deepEqual(await page.ev(modal), on(false));
        await page.key('t');
        await page.waitFor(`document.querySelector('dialog.slide-in[aria-label="Milestone issues"]').open`, { what: 't opens it' });
    }
};

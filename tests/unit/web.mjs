import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import { request } from 'node:http';
import { createServer as netServer } from 'node:net';
import { codeDir } from './helpers.mjs';

// The Vue islands (web/dist): served with their types behind the Host check, their tags in index.html only once built
{
    const dist = mkdtempSync(join(tmpdir(), 'hb-web-')), dir = mkdtempSync(join(tmpdir(), 'hb-web-home-'));
    const port = await new Promise(r => { const s = netServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
    const get = (path, host = `localhost:${port}`) => new Promise((ok, fail) => request({ host: '127.0.0.1', port, path, headers: { host } }, res => {
        let body = '';
        res.on('data', c => { body += c; });
        res.on('end', () => ok({ status: res.statusCode, type: res.headers['content-type'], body }));
    }).on('error', fail).end());
    const child = spawn(process.execPath, ['server.mjs'], { cwd: join(import.meta.dirname, '../..'), env: { ...process.env, HOME: dir, PORT: String(port), HOMEBASE_DIR: dir, HOMEBASE_CODE_DIR: codeDir(join(dir, 'code')), HOMEBASE_STATUSLINE_DIR: dir, HOMEBASE_TMUX_SOCKET: 'homebase-test-none', HOMEBASE_CLAUDE_BIN: join(import.meta.dirname, '../fixtures/fake-claude.sh'), HOMEBASE_WEB_DIST: dist }, stdio: ['ignore', 'pipe', 'inherit'] });
    try {
        await new Promise((ok, fail) => { let out = ''; child.stdout.on('data', c => { out += c; if (out.includes('Homebase on')) ok(); }); child.on('exit', fail); });
        assert.doesNotMatch((await get('/')).body, /\/web\/main/, 'not built: the page loads no island files');
        assert.equal((await get('/web/main.js')).status, 404);
        writeFileSync(join(dist, 'main.js'), 'export const mount = () => {};');
        writeFileSync(join(dist, 'main.css'), '.hb-island {}');
        assert.match((await get('/')).body, /<link rel="stylesheet" href="\/web\/main.css">\n<script type="module" src="\/web\/main.js"><\/script>/, 'built: no restart needed');
        assert.deepEqual(await get('/web/main.js'), { status: 200, type: 'text/javascript; charset=utf-8', body: 'export const mount = () => {};' });
        assert.deepEqual(await get('/web/main.css'), { status: 200, type: 'text/css; charset=utf-8', body: '.hb-island {}' });
        assert.equal((await get('/web/main.js', 'evil.com')).status, 403, 'the Host check applies');
        assert.equal((await get('/web/other.js')).status, 404, 'only the fixed pair');
    } finally {
        child.kill();
        rmSync(dist, { recursive: true, force: true });
        rmSync(dir, { recursive: true, force: true });
    }
    console.log('ok web islands served');
}

// Only a user gesture changes the open chat: selectChat( is called only from these click, key and link handlers, and
// bindChat( / focusChat( only inside public/chat.js. A new auto-switch fails here instead of reaching the user.
{
    const root = join(import.meta.dirname, '../..');
    const files = execFileSync('git', ['ls-files', 'public/*.js', 'web/src'], { cwd: root, encoding: 'utf8' }).split('\n').filter(f => /\.(js|ts|vue)$/.test(f));
    const allowed = {
        'public/app.js': 'link, created project, notification click',
        'public/list.js': 'row click',
        'web/src/composables/useChatHead.ts': 'chat tabs, Back, Next, Switch',
        'web/src/composables/useChatList.ts': 'chat list rows',
        'web/src/composables/useChatRows.ts': 'row and menu clicks',
        'web/src/composables/useStepIn.ts': 'Step in',
        'web/src/composables/useIssues.ts': 'Check on it',
        'web/src/islands/Board/ActionButton.vue': 'Open reviewer',
    };
    const calls = f => readFileSync(join(root, f), 'utf8').split('\n').flatMap((l, i) => /\b(selectChat|bindChat|focusChat)\(/.test(l) && !/^\s*(\/\/|\*)/.test(l) ? [`${f}:${i + 1}`] : []);
    const bad = files.filter(f => f !== 'public/chat.js' && !(f in allowed)).flatMap(calls);
    assert.deepEqual(bad, [], 'a chat switch outside the click/key/link allowlist');
    for (const f of Object.keys(allowed)) {
        assert.ok(calls(f).length, `${f} no longer switches chats: drop it from the allowlist`);
        assert.ok(!readFileSync(join(root, f), 'utf8').match(/\b(bindChat|focusChat)\(/), `${f} calls bindChat/focusChat: go through selectChat`);
    }
    console.log('ok chat switches only from the allowlist');
}

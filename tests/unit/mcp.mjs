// Homebase's MCP (bin/homebase-mcp.mjs): the JSON-RPC protocol, its tools against a fake API, its wiring by claudeLine, and the
// server side: set_waiting's report with options, and a chat with the MCP waiting on you only so (sessions.mjs attachReports).
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { handle, tools, serve, TOOLS } from '../../bin/homebase-mcp.mjs';
import { mcpFlag, claudeLine } from '../../server/tmux.mjs';
import { noticeOf } from '../../server/notices.mjs';
import { report, reports, mcpChats, markMcp, isMcp, loadReports } from '../../server/reports.mjs';
import { attachReports } from '../../server/sessions.mjs';
import { callerChat } from '../../server/helpers.mjs';
import { chatState, facts } from '../../server/liveness.mjs';
import { helpers } from '../../server/tmux.mjs';

{
    // the protocol: initialize, tools/list, tools/call (a tool's error is a result with isError), notifications, unknown methods
    const impl = { set_status: async a => `got ${a.phase}`, helper_read: async () => { throw new Error('no such helper'); } };
    const init = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'c' } } }, impl);
    assert.deepEqual(init, { jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'homebase', version: '1' } } }, 'the client\'s version is answered');
    assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, impl), null, 'a notification gets no answer');
    const list = await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, impl);
    assert.deepEqual(list.result.tools.map(t => t.name), ['helper_start', 'helper_send', 'helper_read', 'helper_stop', 'set_status', 'set_waiting']);
    assert.ok(list.result.tools.every(t => t.inputSchema.type === 'object' && t.description));
    assert.deepEqual(await handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'set_status', arguments: { phase: 'doing' } } }, impl),
        { jsonrpc: '2.0', id: 3, result: { content: [{ type: 'text', text: 'got doing' }] } });
    assert.deepEqual((await handle({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'helper_read', arguments: { id: 'x' } } }, impl)).result,
        { content: [{ type: 'text', text: 'no such helper' }], isError: true });
    assert.equal((await handle({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'nope' } }, impl)).error.code, -32602);
    assert.equal((await handle({ jsonrpc: '2.0', id: 6, method: 'resources/list' }, impl)).error.code, -32601);
    assert.deepEqual(await handle({ jsonrpc: '2.0', id: 7, method: 'ping' }, impl), { jsonrpc: '2.0', id: 7, result: {} });
    console.log('ok mcp protocol');
}

{
    // over stdio: one message per line in, one answer per line out; it says hello to Homebase as the caller
    const input = new PassThrough(), output = new PassThrough();
    const dir = mkdtempSync(join(tmpdir(), 'hb-mcp-'));
    const lines = serve(input, output, { HOMEBASE_DIR: dir, HOMEBASE_PORT: '1', HOMEBASE_SESSION_ID: 's1' }); // no token, no server: tools fail as results
    const got = [];
    output.on('data', d => got.push(...String(d).trim().split('\n').map(l => JSON.parse(l))));
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })}\nnot json\n`);
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'set_status', arguments: { phase: 'doing' } } })}\n`);
    for (let i = 0; i < 50 && got.length < 3; i++) {
        await new Promise(r => setTimeout(r, 20));
    }
    lines.close();
    assert.equal(got.find(m => m.id === 1).result.serverInfo.name, 'homebase');
    assert.equal(got.find(m => m.error)?.error.code, -32700, 'a broken line is a parse error');
    assert.match(got.find(m => m.id === 2).result.content[0].text, /no token/);
    assert.equal(got.find(m => m.id === 2).result.isError, true);
    rmSync(dir, { recursive: true });
    console.log('ok mcp stdio');
}

{
    // the tools call the same endpoints as the CLI, as the caller (parent= its tmux, else session=)
    const calls = [];
    const api = async (path, opts = {}) => {
        calls.push([opts.method ?? 'GET', path, opts.body]);
        return path.startsWith('/api/helpers/start') ? { id: 'abcdef1234', title: 'Fix it', branch: 'helper/fix-it', cwd: '/w' }
            : path.startsWith('/api/helpers?') ? [{ id: 'h1', status: 'idle' }, { id: 'h2', status: 'closed' }]
                : path.startsWith('/api/helpers/stop') ? { id: 'h1aaaaaaa' } : path.startsWith('/api/helpers/') && !path.includes('?') ? { id: 'h1aaaaaaa', title: 'T', status: 'idle', tldr: 'green' } : 'ok';
    };
    const t = tools({ parent: 'cc-1' }, api);
    assert.match(await t.helper_start({ title: 'Fix it', brief: 'Do it', no_worktree: true }), /^started abcdef1234 \(Fix it\) on helper\/fix-it/);
    assert.deepEqual(calls.pop(), ['POST', '/api/helpers/start?title=Fix+it&no-worktree=1&parent=cc-1', 'Do it']);
    assert.equal(await t.helper_send({ all: true, message: 'go' }), 'sent h1', 'all: the ones not closed');
    assert.deepEqual(calls.pop(), ['POST', '/api/helpers/send?id=h1&parent=cc-1', 'go']);
    await assert.rejects(t.helper_send({ message: 'go' }), /ids or all/);
    assert.match(await t.helper_read({ id: 'h1' }), /TLDR: green/);
    assert.match(await t.helper_stop({ id: 'h1', keep_worktree: true }), /^stopped h1aaaaaa/);
    assert.deepEqual(calls.pop(), ['POST', '/api/helpers/stop?id=h1&keep-worktree=1&parent=cc-1', undefined]);
    await t.set_status({ phase: 'doing', text: 'Running tests', mr: '!5' });
    assert.deepEqual(calls.pop(), ['POST', '/api/status?parent=cc-1', JSON.stringify({ phase: 'doing', mr: '!5', text: 'Running tests' })]);
    await assert.rejects(t.set_status({ phase: 'needs-you' }), /set_waiting/);
    await tools({ session: 's1' }, api).set_waiting({ question: 'Ship it?', options: ['Yes', 'No'] });
    assert.deepEqual(calls.pop(), ['POST', '/api/status?session=s1', JSON.stringify({ phase: 'needs-you', mr: null, text: 'Ship it?', options: ['Yes', 'No'] })]);
    assert.equal(TOOLS.find(x => x.name === 'set_waiting').inputSchema.properties.options.maxItems, 4);
    console.log('ok mcp tools');
}

{
    // claudeLine wires it into every chat Homebase starts, with the chat's session id when the line names one
    const flag = mcpFlag(' --resume 1234-ab', { PORT: '5000', HOMEBASE_DIR: '/hb' });
    const cfg = JSON.parse(flag.match(/^ --mcp-config '(.*)'$/)[1]);
    assert.equal(cfg.mcpServers.homebase.command, process.execPath);
    assert.match(cfg.mcpServers.homebase.args[0], /bin\/homebase-mcp\.mjs$/);
    assert.deepEqual(cfg.mcpServers.homebase.env, { HOMEBASE_PORT: '5000', HOMEBASE_DIR: '/hb', HOMEBASE_SESSION_ID: '1234-ab' });
    assert.equal(JSON.parse(mcpFlag('', {}).match(/'(.*)'/)[1]).mcpServers.homebase.env.HOMEBASE_SESSION_ID, undefined);
    assert.ok(claudeLine(' --session-id x', '/none', { saver: false, checks: '' }).includes(' --mcp-config '));
    assert.ok(!claudeLine('', '/none', { saver: false, checks: '', mcp: false }).includes('--mcp-config'));
    console.log('ok mcp wiring');
}

{
    // session= finds the caller through /clear, as parent= does by tmux
    const list = [{ id: 'a', tmux: 'cc-1', created: 1 }, { id: 'b', tmux: 'cc-1', clearedFrom: 'a', created: 2 }, { id: 'h', tmux: null }];
    const q = o => new URLSearchParams(o);
    assert.equal(callerChat(list, q({ parent: 'cc-1' })).id, 'b');
    assert.equal(callerChat(list, q({ session: 'a' })).id, 'b', 'a /clear-ed id: its successor');
    assert.equal(callerChat(list, q({ session: 'h' })).id, 'h');
    assert.equal(callerChat(list, q({})), undefined);
    console.log('ok mcp caller');
}

{
    // set_waiting: a needs-you report with options; the chat waits on you with them, and only so once its MCP runs
    const dir = mkdtempSync(join(tmpdir(), 'hb-mcpr-'));
    loadReports(dir);
    await report(dir, 'w1', { phase: 'needs-you', text: 'Ship it?', options: [' Yes ', 'No'] }, 10);
    assert.deepEqual(reports.get('w1'), { phase: 'needs-you', mr: null, text: 'Ship it?', options: ['Yes', 'No'], at: 10 });
    await assert.rejects(report(dir, 'w1', { phase: 'needs-you', text: 'x', options: ['1', '2', '3', '4', '5'] }), { status: 400 });
    await assert.rejects(report(dir, 'w1', { phase: 'needs-you', text: 'x', options: 'Yes' }), { status: 400 });
    const idle = extra => ({ status: 'idle', asking: false, needsYou: false, lastInputAt: 0, ...extra });
    const w = idle({ id: 'w1', tmux: 'cc-w' });
    attachReports([w], null);
    assert.deepEqual([w.needsYou, w.needsText, w.asks, w.waitOptions], [true, 'Ship it?', 'Ship it?', ['Yes', 'No']]);
    assert.deepEqual(chatState(w, { process: 'running' }).waits, { kind: 'reply', question: 'Ship it?', options: ['Yes', 'No'] });
    // the user's answer ends it
    const answered = idle({ id: 'w1', tmux: 'cc-w', lastInputAt: 11 });
    attachReports([answered], null);
    assert.equal(answered.needsYou, false);
    // reply text says needs you: counts for a chat without the MCP, not for one with it
    const text = id => idle({ id, tmux: `cc-${id}`, needsYou: true, needsText: 'From the text', asks: 'see !5', needsId: 'r1' });
    const plain = text('p1'), withMcp = text('m1');
    markMcp('cc-m1');
    attachReports([plain, withMcp], null);
    assert.deepEqual([plain.needsYou, plain.needsText], [true, 'From the text'], 'no MCP: the text fallback');
    assert.deepEqual([withMcp.mcp, withMcp.needsYou, withMcp.needsText, withMcp.asks, withMcp.needsId], [true, false, null, null, null], 'MCP: set_waiting only');
    assert.equal(chatState(withMcp, { process: 'running' }).waits, null);
    markMcp(null);
    markMcp('x'.repeat(101));
    assert.equal(mcpChats.size, 1, 'only a tmux name or session id is kept');
    // a reload keeps it: MCP chats read from mcp.json, and their decision-like reply is no needs you note
    await new Promise(r => setTimeout(r, 50));
    loadReports(dir);
    assert.ok(isMcp({ tmux: 'cc-m1' }) && !isMcp({ tmux: 'cc-p1' }), 'MCP-ness survives loadReports');
    const h = { id: 'm1', tmux: 'cc-m1', title: 'T' };
    assert.equal(noticeOf(h, { status: 'idle', outcome: 'finished', replyAt: 5, reply: 'Done.\n\nShould I push it?' }).key, 'done@5', 'MCP chat: asksDecision is not read');
    assert.equal(noticeOf({ ...h, id: 'p1', tmux: 'cc-p1' }, { status: 'idle', outcome: 'finished', replyAt: 5, reply: 'Done.\n\nShould I push it?' }).key, 'needs@5@');
    mcpChats.clear();
    rmSync(dir, { recursive: true });
    console.log('ok mcp waiting');
}

{
    // a report ends when its chat's process is closed as processOf judges it (server/liveness.mjs), not before: a headless
    // helper's `claude -p` that has not registered yet keeps its set_waiting
    const dir = mkdtempSync(join(tmpdir(), 'hb-mcpc-'));
    loadReports(dir);
    const now = Date.now(), hid = '00000009-2222-4333-8444-555555555555';
    helpers.set(hid, { id: hid, parent: 'p', cwd: '/x', model: 'sonnet', at: now - 120_000 });
    await report(dir, hid, { phase: 'needs-you', text: 'Merge?' }, now - 30_000);
    await report(dir, 'main1', { phase: 'needs-you', text: 'Ship?' }, now - 30_000);
    const f = facts([], new Map(), { open: [], child: () => null, now });
    const row = (id, entrypoint) => ({ id, status: 'idle', asking: false, needsYou: false, lastInputAt: 0, entrypoint, updated: now - 60_000 });
    const helper = row(hid, 'sdk-cli'), main = row('main1', 'cli');
    attachReports([helper, main], f);
    assert.equal(helper.needsText, 'Merge?', 'a headless helper not in the registry yet is not closed');
    assert.equal(main.needsYou, false, 'a CLI chat the registry no longer holds is closed: its report ends');
    assert.equal(reports.has('main1'), false);
    helpers.delete(hid);
    rmSync(dir, { recursive: true });
    console.log('ok report ends on a closed process');
}

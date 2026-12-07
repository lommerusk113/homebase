// Helper notices (server/notices.mjs): one note per reply to a running parent, held while the parent is closed, none for a stop.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { facts } from '../../server/liveness.mjs';
import { loadNotices, noticeHelpers, noticeOf } from '../../server/notices.mjs';
import { helpers } from '../../server/tmux.mjs';
import { now } from './helpers.mjs';

process.env.HOMEBASE_HELPER_DRIVER = 'tmux';
const uuid = n => `${String(n).padStart(8, '0')}-2222-4333-8444-555555555555`;
const P = uuid(90), M = 60_000;
const F = (o = {}) => facts(['cc-00000090', 'cc-00000001'], null, { child: () => null, open: [], idleClosed: () => false, ...o });
const h = { id: uuid(1), parent: P, title: 'Fix login', at: now - 60 * M, closedAt: null, branch: null, cwd: '/x' };
const list = (extra = {}) => [{ id: P, tmux: 'cc-00000090', lastActivity: now }, { id: uuid(1), status: 'idle', asking: false, needsYou: false, lastActivity: now - M, lastReply: 'Done.\n**TLDR:** all **green**', lastReplyAt: now - M, ...extra }];

{
    assert.equal(noticeOf(h, { status: 'working', replyAt: 1 }), null);
    assert.equal(noticeOf(h, { status: 'idle', outcome: 'finished', replyAt: 5, tldr: 'all green' }).text, 'Helper "Fix login" finished: all green (homebase helper read 00000001)');
    assert.equal(noticeOf(h, { status: 'needs you', outcome: 'needs-you', replyAt: 5 }).text, 'Helper "Fix login" needs you (homebase helper read 00000001)');
    assert.equal(noticeOf(h, { status: 'idle', outcome: 'finished', replyAt: 6, tldr: 'Rebase is intact, not pushed. Tell me whether to force-push.' }).text, 'Helper "Fix login" needs you (homebase helper read 00000001)', 'a report leaving a decision is a needs you');
    assert.equal(noticeOf(h, { status: 'idle', outcome: 'finished', replyAt: 6, reply: 'Rebased.\n\nShould I push it?' }).key, 'needs@6@', 'its last line counts without a TLDR');
    assert.equal(noticeOf({ ...h, closedReason: 'closed on request' }, { status: 'closed', outcome: null, replyAt: 5 }), null, 'stopped by the main chat: no note');
    assert.ok(noticeOf({ ...h, closedReason: 'reaper: idle for 30 min' }, { status: 'closed', outcome: 'finished', replyAt: 5, tldr: 'ok' }), 'reaped before its note went: still told');
    // reaped while waiting on the user: still a needs you, same key as the note already told, never a finished
    const told = noticeOf(h, { status: 'needs you', outcome: 'needs-you', replyAt: 5, question: 'Push?' });
    const reaped = noticeOf({ ...h, closedReason: 'reaper: waited on you for 24 h' }, { status: 'closed', outcome: 'needs-you', replyAt: 5, question: 'Push?' });
    assert.equal(reaped.key, told.key);
    assert.match(reaped.text, /needs you/);
    // closed with a question in its report: nobody can answer in its chat, so the note carries it for the parent to ask
    const shut = { ...h, closedAt: now, closedReason: 'reaper: idle for 30 min' };
    const asked = noticeOf(shut, { status: 'closed', outcome: 'finished', replyAt: 6, tldr: 'Rebase is intact. Tell me whether to force-push.' });
    assert.match(asked.text, /^Helper "Fix login" finished with a question for you: Rebase is intact\. Tell me whether to force-push\.\. It is closed: ask it yourself with set_waiting/);
    assert.doesNotMatch(asked.text, /^Helper "Fix login" needs you/);
    assert.match(noticeOf({ ...shut, closedReason: 'reaper: waited on you for 24 h' }, { status: 'closed', outcome: 'needs-you', replyAt: 5, question: 'Push?' }).text, /question for you: Push\?/);
    assert.match(noticeOf(h, { status: 'needs you', outcome: 'needs-you', replyAt: 5, question: 'Push?' }).text, /^Helper "Fix login" needs you/, 'a live helper keeps the plain note');
    assert.match(noticeOf(shut, { status: 'closed', outcome: 'finished', replyAt: 5, tldr: 'ok' }).text, /finished: ok/, 'closed without a question: finished');
    // its claude exited, with and without a reply
    const gone = { ...h, closedReason: 'reaper: its claude exited' };
    assert.match(noticeOf(gone, { status: 'closed', outcome: 'exited', replyAt: null }).text, /Helper "Fix login" stopped: its claude exited/);
    assert.equal(noticeOf(gone, { status: 'closed', outcome: 'exited', replyAt: 5 }).key, noticeOf(h, { status: 'exited', outcome: 'exited', replyAt: 5 }).key);
    // a stream helper whose process is gone mid-turn
    assert.match(noticeOf(h, { status: 'stopped', outcome: 'stopped', why: 'its process is gone mid-turn', replyAt: 5 }).text, /stopped: its process is gone mid-turn/);
}

{
    const dir = mkdtempSync(join(tmpdir(), 'hb-notices-')), sent = [];
    const send = async (id, text) => { sent.push([id, text]); };
    helpers.clear();
    helpers.set(h.id, h);
    loadNotices(dir);
    assert.deepEqual(await noticeHelpers(list(), F(), { send, now }), [], 'first run: what is finished already counts as told');
    assert.deepEqual(await noticeHelpers(list({ lastReplyAt: now }), F({ idleClosed: id => id === P }), { send, now }), [], 'parent idle-closed: held');
    assert.deepEqual(await noticeHelpers(list({ lastReplyAt: now }), F(), { send, now }), [h.id], 'parent running again: sent');
    assert.deepEqual(await noticeHelpers(list({ lastReplyAt: now }), F(), { send, now }), [], 'once per reply');
    assert.deepEqual(sent, [[P, 'Helper "Fix login" finished: all green (homebase helper read 00000001)']]);
    await new Promise(r => setTimeout(r, 50));
    loadNotices(dir); // a reload: still told
    assert.deepEqual(await noticeHelpers(list({ lastReplyAt: now }), F(), { send, now }), [], 'once across a reload');
    const failing = async () => { throw new Error('Claude is asking a question'); };
    assert.deepEqual(await noticeHelpers(list({ needsYou: true, lastReplyAt: now + 1 }), F(), { send: failing, now }), [], 'a refused send');
    assert.deepEqual(await noticeHelpers(list({ needsYou: true, lastReplyAt: now + 1 }), F(), { send, now }), [h.id], 'is tried again');
    assert.match(sent.at(-1)[1], /needs you/);
    // a finished background task starts a turn of its own (a <task-notification>, no prompt of yours): its new reply restates the
    // hand-back, so no second note; the next real prompt's reply is told
    const handBack = { lastTypedAt: now + 2, lastReplyAt: now + 3, lastReply: '**TLDR:** checks pass. Merge it.' };
    assert.deepEqual(await noticeHelpers(list(handBack), F(), { send, now }), [h.id], 'a hand-back');
    assert.deepEqual(await noticeHelpers(list({ ...handBack, lastReplyAt: now + 4, lastReply: '**TLDR:** all checks pass. Merge it.' }), F(), { send, now }), [], 'a task notification turn: no second note');
    assert.deepEqual(await noticeHelpers(list({ lastTypedAt: now + 5, lastReplyAt: now + 6 }), F(), { send, now }), [h.id], 'the next prompt\'s reply is told');
    helpers.clear();
}
console.log('notices ok');

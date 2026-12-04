import { canned } from '../../web/src/lib/canned.ts';

// The server no longer lists a silent subagent (server/items.mjs deadSub: it can't be continued), so the board never has this
// row by itself. `open(storage, { stopped: true })` adds it to every /api/sessions answer, as a stopped helper of the master:
// a row with Continue and its ⋮, for the tests of those. Its transcript is the fixture's agent-stopped subagent.
const row = { key: 'agent-stopped', pr: null, prState: null, title: 'Investigate flaky test', agentId: 'agent-stopped', agentDescription: 'Investigate flaky test',
    agentStatus: 'stopped', helperSession: null, column: 'needs-you', state: { kind: 'silent', reason: 'silent' }, stage: 1, stageLabel: 'Working',
    next: 'No output for 20m — may still be working · Continue nudges it', action: canned('continue', 'Investigate flaky test'), tldr: null, body: '', branch: null, worktreePath: null, gate: null };

export const stoppedHelperScript = masterId => `(() => { const f = window.fetch; window.fetch = async (u, o) => {
    const r = await f(u, o);
    if (!String(u).startsWith('/api/sessions')) return r;
    const j = await r.json(), m = j.find(s => s.id === '${masterId}'), base = m?.items.find(i => i.agentId === 'agent-notes');
    if (base && !m.items.some(i => i.key === 'agent-stopped')) m.items.push({ ...base, ...${JSON.stringify(row)}, since: base.since - 1, updated: Date.now() - 1200_000 });
    return new Response(JSON.stringify(j), { headers: { 'content-type': 'application/json' } });
}; })();`;

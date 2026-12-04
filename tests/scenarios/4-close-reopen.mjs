// Close / reopen: a helper commits and is stopped, its worktree kept. A send re-opens it in that worktree and reaches the fake.
// Kept open while its chat is on screen, it is reaped after 31 min unviewed (phase 3: today nothing is reaped once the idle parent's
// tmux is gone). Phase 4: opening a closed helper's chat (the transcript GET) is read-only: it stays closed and starts nothing.
import { existsSync } from 'node:fs';

export default async t => {

    const parent = await t.mainChat(t.repo());
    const h = await t.startHelper(parent, { brief: 'hi' });
    await t.until('the helper finished its first turn', async () => (await t.helper(h.id))?.done && t.got('hi'));
    t.git(h.cwd, 'commit', '-q', '--allow-empty', '-m', 'work');

    const out = await t.api(`/api/helpers/stop?id=${h.id}`, { method: 'POST' });
    t.check(/^kept/.test(out.worktree), `stopped, worktree ${out.worktree}`);
    t.check((await t.helper(h.id)).kept, 'the registry says kept');

    await t.send(h.id, 'carry on');
    await t.until('a send re-opened it and reached the fake', async () => !(await t.helper(h.id)).closedAt && t.got('carry on'));
    t.check(existsSync(h.cwd), 'in its worktree');
    await t.until('that turn ended', async () => (await t.helper(h.id))?.done);

    await t.advance(31 * 60_000, { every: () => t.view(h.id) });
    t.check(!(await t.helper(h.id)).closedAt, 'kept open for 31 min while on screen');
    await t.advance(31 * 60_000);
    t.check(t.idleClosed().includes(parent.id) && !t.hasTmux(parent.tmux), 'the parent was closed as idle meanwhile: no tmux session runs');
    // today reapDecisions bails out on an empty tmux list ("nothing loaded yet"), so with every tmux chat idle-closed no stream helper is ever reaped
    t.phase(3, 'liveness no longer reads the tmux list: the reaper runs with no tmux session left');
    await t.until('reaped as idle once unviewed', async () => /idle for 30 min/.test((await t.helper(h.id)).closedReason ?? ''));

    t.phase(4, 'the transcript GET no longer re-opens a closed helper (ensureOpen on write paths only)');
    const before = t.launches();
    await t.view(h.id);
    t.check(t.launches() === before && !t.hasTmux(`cc-${h.id.slice(0, 8)}`), 'opening its chat started no process');
    t.check((await t.helper(h.id)).closedAt, 'opening its chat left it closed');
};

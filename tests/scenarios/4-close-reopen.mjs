// Close / reopen: a helper commits and is stopped, its worktree kept. A send re-opens it in that worktree and reaches the fake.
// Kept open while its chat is on screen, it is reaped after 31 min unviewed, also once the idle parent's tmux is gone (the reaper
// reads server/liveness.mjs, not the tmux list). Opening a closed helper's chat (the transcript GET) is read-only: it stays closed and starts nothing.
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
    await t.until('reaped as idle once unviewed', async () => /idle for 30 min/.test((await t.helper(h.id)).closedReason ?? ''));

    const before = t.launches();
    await t.view(h.id);
    t.check(t.launches() === before && !t.hasTmux(`cc-${h.id.slice(0, 8)}`), 'opening its chat started no process');
    t.check((await t.helper(h.id)).closedAt, 'opening its chat left it closed');

    // a write that is not a send re-opens an idle-closed chat too: an answer to its question
    t.check(t.idleClosed().includes(parent.id) && !t.hasTmux(parent.tmux), 'the parent is still idle-closed');
    await t.api(`/api/question?tmux=${parent.tmux}&option=0&label=x`, { method: 'POST' }).catch(() => {}); // nothing to answer in the fake: the re-open is what counts
    await t.until('answer to an idle-closed chat re-opens it', () => t.hasTmux(parent.tmux) && !t.idleClosed().includes(parent.id));
};

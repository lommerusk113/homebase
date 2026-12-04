// Idle-close the parent: a helper works while its parent chat sits idle. After 16 min the parent is closed as idle and the helper
// is left alone; when the helper finishes it is not reaped, and the parent's next write resumes the parent. Phase 5: the finish
// note waits for the parent and is in its chat after that resume.
export default async t => {

    const parent = await t.mainChat(t.repo());
    const h = await t.startHelper(parent, { brief: 'sleep 9000' });
    await t.until('the helper works', async () => (await t.helper(h.id))?.status === 'working');

    await t.advance(16 * 60_000);
    await t.until('the parent is closed as idle', () => t.idleClosed().includes(parent.id) && !t.hasTmux(parent.tmux));
    const v = await t.helper(h.id);
    t.check(v.status === 'working' && !v.closedAt, `the helper is untouched (${v.status})`);

    await t.until('the helper finishes', async () => (await t.helper(h.id))?.done, { timeout: 15_000 });
    await t.advance(2 * 60_000);
    t.check(!(await t.helper(h.id)).closedAt, 'the finished helper is not reaped');

    await t.send(parent.id, 'what did the helper do?');
    await t.until('the parent resumed and got the message', () => t.hasTmux(parent.tmux) && t.typed(parent.id).includes('what did the helper do?'), { timeout: 20_000 });

    t.phase(5, 'a finish note held for an idle-closed parent is delivered after its next start');
    await t.until('the finish note is in the parent\'s chat', () => t.typed(parent.id).some(x => /^Helper ".*" finished/.test(x)), { timeout: 3000 });
};

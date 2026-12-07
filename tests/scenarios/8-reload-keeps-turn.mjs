// Reload keeps the turn: a stream helper is mid-turn (a long Bash, a test run) when the server reloads (ship). Its claude outlives
// the server: the new server adopts the same process, which finishes the turn it was in. No interrupt, no second claude, no
// "carry on" message; the parent hears "finished" once and never "stopped".
export default async t => {

    const parent = await t.mainChat(t.repo());
    const h = await t.startHelper(parent, { brief: 'sleep 4000' });
    await t.until('the helper works', async () => (await t.helper(h.id))?.status === 'working');
    const launches = t.launches();

    await t.restart();
    const seen = t.history('helper').length;
    await t.until('working after the restart', async () => (await t.helper(h.id))?.status === 'working', { timeout: 5000, every: 100 });
    await t.until('the turn it was in ends: done', async () => (await t.helper(h.id))?.done, { timeout: 15_000 });
    const after = t.history('helper').slice(seen);
    t.check(!after.some(x => /stopped/.test(x)), `never stopped after the restart (${after.join(' → ')})`);
    t.check(t.launches() === launches, `the same claude finished the turn, none started (${t.launches() - launches} new)`);
    t.check(!t.fakeLog().some(l => l.type === 'control_request' && l.request?.subtype === 'interrupt'), 'never interrupted');
    t.check(!t.got('Homebase restarted during your turn'), 'no carry-on message');
    t.check(/slept sleep 4000/.test((await t.helper(h.id)).reply ?? ''), 'its reply is the one of the turn it was in');

    await t.until('the parent got one "finished" note', () => t.typed(parent.id).filter(x => /^Helper ".*" finished/.test(x)).length === 1, { timeout: 5000 });
    t.check(!t.typed(parent.id).some(x => /^Helper ".*" stopped/.test(x)), 'no "stopped" note');
};

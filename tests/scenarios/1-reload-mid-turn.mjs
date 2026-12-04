// Reload mid-turn: a stream helper is in a long turn when the server restarts (ship, reload). It must be resumed and seen working
// again within 5 s, never "stopped" meanwhile; when it finishes it is done once, and the parent's `homebase helper wait` returns
// once, with the reply of the turn that really ended. Phase 5: the server tells the parent itself, once.
import { sleep } from './harness.mjs';

export default async t => {

    const parent = await t.mainChat(t.repo());
    const h = await t.startHelper(parent, { brief: 'sleep' });
    await t.until('the helper works', async () => (await t.helper(h.id))?.status === 'working');
    let waited = null;
    t.wait([h.id]).then(r => { waited = { at: Date.now(), r }; }, e => { waited = { error: e }; });

    await t.restart();
    const back = Date.now(), seen = t.history('helper').length;
    const states = [];
    await t.until('working again within 5 s of the restart', async () => {
        const v = await t.helper(h.id);
        states.push(v.status);
        return v.status === 'working';
    }, { timeout: 5000, every: 100 });
    t.check(!states.includes('stopped'), `never stopped after the restart (saw ${states.join(', ')})`);
    t.check(t.fakeLog().some(l => l.type === 'user' && /Homebase restarted during your turn/.test(l.message?.content)), 'the fake got RESUMED');

    await t.until('the resumed turn ends: done', async () => (await t.helper(h.id))?.done, { timeout: 10_000 });
    await t.until('the parent\'s wait returned', () => waited, { timeout: 5000 });
    t.check(!waited.error, `wait did not fail (${waited.error?.message})`);
    t.check(waited.at > back && /slept/.test(waited.r[0]?.reply ?? ''), `wait returned with the resumed turn's reply, not earlier (got "${waited.r[0]?.reply?.slice(0, 80)}")`);
    await sleep(1500); // the watcher sees it settle
    const after = t.history('helper').slice(seen);
    t.check(after.filter((x, i) => /\(done\)/.test(x) && !/\(done\)/.test(after[i - 1] ?? '')).length === 1, `done once after the restart (${after.join(' → ')})`);

    t.phase(5, 'the server sends the parent a "Helper finished" note');
    await t.until('the parent got one "Helper … finished" note', () => t.typed(parent.id).filter(x => /^Helper ".*" finished/.test(x)).length === 1, { timeout: 3000 });
};

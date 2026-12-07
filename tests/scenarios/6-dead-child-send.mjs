// Dead child: a stream helper's claude dies while it is idle (the Mac slept). It never reads as working; a send resumes it
// (--resume) and the message reaches it. A resume whose claude dies at once (not on PATH) fails the send loudly, and leaves no
// turn recorded that would show it working for days.
import { writeFileSync } from 'node:fs';
import { sleep } from './harness.mjs';

export default async t => {

    const parent = await t.mainChat(t.repo());
    const h = await t.startHelper(parent, { brief: 'hi' });
    await t.until('the first turn ended', async () => (await t.helper(h.id))?.done && t.got('hi'));

    process.kill(t.fakeLog().filter(l => l.args).at(-1).pid, 'SIGKILL');
    await sleep(1000);
    const v = await t.helper(h.id);
    t.check(v.status !== 'working' && v.done, `its claude died while idle: ${v.status}, done`);

    writeFileSync(`${t.env.FAKE_LOG}.die`, ''); // the next claude exits at once with 127
    const err = await t.send(h.id, 'lost message').then(() => null, e => e);
    t.check(err && !t.got('lost message'), `a send whose resume died at once failed loudly (${err?.message})`);
    await sleep(1000);
    const after = await t.helper(h.id);
    t.check(after.status !== 'working' && after.done, `not working after the failed resume (${after.status})`);

    const before = t.launches();
    await t.send(h.id, 'The Mac is awake now');
    await t.until('a send resumed it and the message reached it', () => t.launches() > before && t.fakeLog().filter(l => l.args).at(-1).args.includes('--resume') && t.got('The Mac is awake now'));
    await t.until('that turn ended', async () => (await t.helper(h.id))?.done);
};

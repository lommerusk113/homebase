import assert from 'node:assert/strict';
import { reasonOf, stuckHint, elapsed, itemDot } from '../../web/src/lib/rows.ts';

{
    const item = (column, pipeline = null) => ({ column, prState: pipeline ? { pipeline: { status: pipeline } } : null });
    assert.equal(reasonOf(item('ready')), 'ready');
    assert.equal(reasonOf(item('needs-you', 'failed')), 'failed', 'a failed pipeline beats a plain needs-you');
    assert.equal(reasonOf(item('needs-you')), 'asks');
    assert.equal(reasonOf(item('doing')), null);
    assert.equal(reasonOf({ asking: true, status: 'working' }), 'asks');
    assert.equal(reasonOf({ needsYou: true, status: 'idle' }), 'asks');
    assert.equal(reasonOf({ died: true, status: 'idle' }), 'died');
    assert.equal(reasonOf({ status: 'idle' }), null);
}
{
    const now = 100 * 60_000;
    assert.equal(stuckHint(now - 9 * 60_000, now), null, 'under 10 min is not stuck');
    assert.deepEqual(stuckHint(now - 12 * 60_000, now), { hint: 'stuck?', tip: 'No output for 12 min' });
    assert.equal(stuckHint(null, now), null);
    assert.equal(elapsed(null, now), '');
    assert.equal(elapsed(now - 30_000, now), '<1m');
    assert.equal(elapsed(now - 12 * 60_000, now), '12m');
    assert.equal(elapsed(now - 80 * 60_000, now), '1h20m');
}
{
    assert.deepEqual(['doing', 'review', 'ready', 'needs-you', 'finished'].map(column => itemDot({ column, prState: null })), ['working', 'review', 'ready', 'asks', 'idle']);
}

// A helper leaves a decision in its final report ("Tell me whether to force-push") without asking it. The parent hears
// `needs you`, never `finished`, so it sends the user to the helper instead of reporting done. When the helper then asks
// with set_waiting, its question and options are on its session (s.waits), which its row shows as buttons.
export default async t => {

    const parent = await t.mainChat(t.repo());
    const h = await t.startHelper(parent, { title: 'Rebase #226', brief: 'Rebase is intact and locally verified, but not pushed. Tell me whether to force-push to the MR branch.' });
    await t.until('the helper ended its turn', async () => (await t.helper(h.id))?.done);

    await t.until('the parent heard the helper needs it', () => t.typed(parent.id).some(x => /^Helper "Rebase #226" needs you/.test(x)), { timeout: 15_000 });
    t.check(!t.typed(parent.id).some(x => /^Helper "Rebase #226" finished/.test(x)), 'no finished note for a report that leaves a decision');

    await t.api(`/api/status?session=${h.id}`, { method: 'POST', body: JSON.stringify({ phase: 'needs-you', text: 'Force-push the rebase to the MR branch?', options: ['Push (recommended)', 'Wait'] }) });
    await t.until('its set_waiting question and options are on its session', async () => {
        const w = (await t.session(h.id))?.waits;
        return w?.kind === 'reply' && w.question === 'Force-push the rebase to the MR branch?' && w.options?.join() === 'Push (recommended),Wait';
    });
};

// Ask then reload: a helper asks an AskUserQuestion; its card has the options. The server then dies with the helper's claude (a
// crash and a reboot, so the ask marker stays on disk) and the helper is resumed. Nothing may show a question whose buttons reach no process, and a send reaches the
// fake. A marker older than its process's start is ignored (server/liveness.mjs), and the server publishes the wait itself
// (s.waits with its options).
export default async t => {

    const parent = await t.mainChat(t.repo());
    const h = await t.startHelper(parent, { brief: 'question' });
    await t.until('the helper asks', async () => (await t.helper(h.id))?.status === 'asking');
    const s = await t.session(h.id);
    t.check(s.asking && s.question === 'Which colour?', `its chat asks "Which colour?" (${s.question})`);
    const card = await t.api(`/api/question?tmux=${s.tmux}`);
    t.check(JSON.stringify(card.question?.options) === '["Red","Blue"]', `the card offers Red and Blue (${JSON.stringify(card.question?.options)})`);

    await t.crash({ withHelpers: true });
    // the open chat reads the board's state, not the marker the crash left: no question, also before the resume ends the turn
    const pane = await t.view(h.id);
    t.check(!pane.asking && !pane.questions?.length && !pane.waits, `the open chat shows no question (${JSON.stringify({ asking: pane.asking, questions: pane.questions, waits: pane.waits })})`);
    const seen = t.history('helper').length;
    await t.until('the resumed helper is idle again', async () => (await t.helper(h.id))?.done, { timeout: 10_000 });
    const after = t.history('helper').slice(seen);
    t.check(!(await t.api(`/api/question?tmux=${s.tmux}`)).question, 'no card to answer');
    await t.send(h.id, 'Red');
    await t.until('a send reached the fake', () => t.got('Red'));

    t.check(!after.some(x => /asking/.test(x)), `no question while resumed after the crash (${after.join(' → ')})`);
    const h2 = await t.startHelper(parent, { brief: 'question', title: 'Ask again', label: 'helper 2' });
    await t.until('the second helper asks', async () => (await t.helper(h2.id))?.status === 'asking');
    const w = (await t.session(h2.id)).waits;
    t.check(w?.kind === 'question' && JSON.stringify(w.options) === '["Red","Blue"]', `s.waits carries the question and options (${JSON.stringify(w)})`);
};

// Ask then reload: a helper asks an AskUserQuestion; its card has the options. The server then dies (a crash, so the ask marker
// stays on disk) and the helper is resumed. Nothing may show a question whose buttons reach no process, and a send reaches the
// fake. Phase 3: a marker older than its process's start is ignored (today the resumed turn shows the dead question until it
// ends), and the server publishes the wait itself (s.waits with its options).
export default async t => {

    const parent = await t.mainChat(t.repo());
    const h = await t.startHelper(parent, { brief: 'question' });
    await t.until('the helper asks', async () => (await t.helper(h.id))?.status === 'asking');
    const s = await t.session(h.id);
    t.check(s.asking && s.question === 'Which colour?', `its chat asks "Which colour?" (${s.question})`);
    const card = await t.api(`/api/question?tmux=${s.tmux}`);
    t.check(JSON.stringify(card.question?.options) === '["Red","Blue"]', `the card offers Red and Blue (${JSON.stringify(card.question?.options)})`);

    await t.crash();
    const seen = t.history('helper').length;
    await t.until('the resumed helper is idle again', async () => (await t.helper(h.id))?.done, { timeout: 10_000 });
    const after = t.history('helper').slice(seen);
    t.check(!(await t.api(`/api/question?tmux=${s.tmux}`)).question, 'no card to answer');
    await t.send(h.id, 'Red');
    await t.until('a send reached the fake', () => t.got('Red'));

    t.phase(3, 'a marker older than its process\'s start is ignored; chatState publishes s.waits');
    t.check(!after.some(x => /asking/.test(x)), `no question while resumed after the crash (${after.join(' → ')})`);
    const h2 = await t.startHelper(parent, { brief: 'question', title: 'Ask again', label: 'helper 2' });
    await t.until('the second helper asks', async () => (await t.helper(h2.id))?.status === 'asking');
    const w = (await t.session(h2.id)).waits;
    t.check(w?.kind === 'question' && JSON.stringify(w.options) === '["Red","Blue"]', `s.waits carries the question and options (${JSON.stringify(w)})`);
};

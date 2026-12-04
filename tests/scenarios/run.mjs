// Scenario tests: `node tests/scenarios/run.mjs [filter...]`. Each file `<n>-<name>.mjs` here is one scenario: a story of actions
// against the real server (tests/scenarios/harness.mjs) with the states expected after each. Slow and tmux-bound, so not in test.mjs.
// A scenario that calls t.phase(n, why) expects its later steps to fail on today's code: a failure there reports as pending for plan
// phase n (docs/plans/rules-to-code.md); passing them anyway fails the run, so the marker gets removed. On a failure the timeline of
// states seen is printed. Exits non-zero when a scenario fails.
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { world, StepFailed } from './harness.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const TIMEOUT_MS = 120_000;
const filters = process.argv.slice(2);
const files = readdirSync(HERE).filter(f => /^\d+-.+\.mjs$/.test(f)).sort((a, b) => parseInt(a) - parseInt(b))
    .filter(f => !filters.length || filters.some(x => f.includes(x)));

let failed = 0;
for (const file of files) {
    const name = file.replace(/\.mjs$/, '');
    const { default: run, fixture = false } = await import(new URL(file, import.meta.url));
    const t = await world(name, { fixture });
    let error = null;
    const began = Date.now();
    try {
        await Promise.race([run(t), new Promise((_, no) => setTimeout(() => no(new StepFailed(`scenario timed out after ${TIMEOUT_MS / 1000}s`)), TIMEOUT_MS).unref())]);
    } catch (e) {
        error = e;
    }
    const secs = `${((Date.now() - began) / 1000).toFixed(0)}s`;
    const phase = t.pending;
    if (!error && !phase) {
        console.log(`ok       ${name} (${secs})`);
    } else if (error && phase) {
        console.log(`pending  ${name} (${secs}): phase ${phase.n}, ${phase.why}\n         failed as expected: ${error.message}`);
    } else {
        failed++;
        const why = !error ? `steps marked for phase ${phase.n} (${phase.why}) passed: remove the t.phase() marker` : error instanceof StepFailed ? error.message : error.stack;
        console.log(`FAIL     ${name} (${secs}): ${why}\n  timeline:\n${t.timeline.map(l => `    ${l}`).join('\n')}`);
        if (process.env.SCENARIO_SERVER_LOG) {
            console.log(`  server log:\n${t.serverLog()}`);
        }
    }
    await t.close();
}
console.log(`${files.length - failed}/${files.length} scenarios ok or pending${failed ? `, ${failed} failed` : ''}`);
process.exit(failed ? 1 : 0);

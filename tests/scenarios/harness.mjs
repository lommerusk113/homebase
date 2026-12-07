// One scenario's world: the real server.mjs on a free port over a temp HOME and Homebase dir, a private tmux server, fake claudes
// that write transcripts (tests/fixtures/fake-claude-tui.mjs, which hands stream helpers to fake-claude-stream.mjs), a test clock
// (HOMEBASE_CLOCK_OFFSET_FILE) and a fast reaper (HOMEBASE_REAP_MS). Never the user's tmux, sessions, ~/.claude or a real claude.
// A watcher polls /api/sessions and /api/helpers?all=1 (both read-only: no "viewed", no report read) and keeps the timeline of
// states, which the runner prints when a step fails.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync, readdirSync, renameSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { api, wait } from '../../bin/homebase.mjs';
import { buildFixture } from '../browser/fixture.mjs';
import { launchChrome, connect } from '../browser/cdp.mjs';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const FAKE = join(REPO, 'tests/fixtures/fake-claude-tui.mjs');
export const REAP_MS = 300;
export const sleep = ms => new Promise(r => setTimeout(r, ms));
const freePort = () => new Promise(r => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });

// A step that fails; `expected` marks one after t.phase(n) (the runner reports it as pending, not as a failure).
export class StepFailed extends Error {}

// fixture: the browser suite's HOME instead of an empty one (tests/browser/fixture.mjs: projects alpha/beta/gamma with transcripts,
// their issues and MRs from stub glab/gh first on PATH)
export async function world(name, { fixture = false } = {}) {

    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'homebase-scenario-')));
    const home = join(dir, 'home'), hb = join(dir, 'homebase'), code = join(dir, 'code'), clock = join(dir, 'clock');
    if (fixture) {
        buildFixture(dir); // writes home/, bin/ (glab, gh) and homebase/ (config, items) under dir
    }
    for (const f of ['server.mjs', 'server/rules.mjs', 'public/styles.css']) { // HOMEBASE_CODE_DIR: the reload watcher's stand-ins (tests/unit/helpers.mjs codeDir)
        mkdirSync(join(code, f, '..'), { recursive: true });
        writeFileSync(join(code, f), '');
    }
    mkdirSync(join(home, 'repos'), { recursive: true });
    mkdirSync(hb, { recursive: true });
    writeFileSync(clock, '0');
    // a `claude` first on PATH that only knows --version: the server asks the installed version at start, never the real one here
    mkdirSync(join(dir, 'bin'), { recursive: true });
    writeFileSync(join(dir, 'bin', 'claude'), '#!/bin/sh\necho "1.0.0 (Claude Code)"\n', { mode: 0o755 });
    // SHELL: Homebase runs `$SHELL -lic <line>`; a login shell's /etc/profile would put the real claude's folder back first on PATH
    writeFileSync(join(dir, 'bin', 'shell'), '#!/bin/sh\n# -lic <line>: run the line with PATH as given\nexec /bin/sh -c "$2"\n', { mode: 0o755 });
    writeFileSync(join(dir, 'settings.json'), '{}');
    const socket = `homebase-scenario-${process.pid}-${name.replace(/\W/g, '')}`;
    const port = await freePort();
    const env = {
        ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}`, HOME: home, PORT: String(port), SHELL: join(dir, 'bin', 'shell'), HOMEBASE_DIR: hb, HOMEBASE_CODE_DIR: code, HOMEBASE_STATUSLINE_DIR: dir,
        HOMEBASE_TMUX_SOCKET: socket, HOMEBASE_CLAUDE_BIN: FAKE, HOMEBASE_CLAUDE_SETTINGS: join(dir, 'settings.json'),
        HOMEBASE_CLOCK_OFFSET_FILE: clock, HOMEBASE_REAP_MS: String(REAP_MS), FAKE_TRANSCRIPT: '1', FAKE_LOG: join(dir, 'fake.log'), HOMEBASE_PORT: String(port)
    };
    for (const k of ['TMUX', 'TMUX_PANE', 'ZDOTDIR', 'HOMEBASE_LAN', 'HOMEBASE_DEMO', 'HOMEBASE_HELPER_DRIVER']) {
        delete env[k];
    }
    const tmuxRun = args => execFileSync('tmux', ['-L', socket, ...args], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

    let server = null, up = false, serverLog = '', offset = 0; // up: listening, its token written (api() exits the process without one)
    const started = Date.now();
    const timeline = [], last = new Map(), history = new Map(); // who -> the states it went through, in order
    const note = (who, state) => {
        if (last.get(who) !== state) {
            last.set(who, state);
            history.set(who, [...(history.get(who) ?? []), state]);
            timeline.push(`${((Date.now() - started) / 1000).toFixed(1).padStart(6)}s ${offset ? `+${Math.round(offset / 60_000)}min ` : ''}${who}: ${state}`);
        }
    };
    const labels = new Map(); // session id -> label
    let watching = true, phase = null, browserProc = null;

    const t = {
        dir, home, env, port, socket, timeline,
        get pending() { return phase; }, // the t.phase() marker, for the runner
        // once closed, an error (not "unreachable"): a background `wait` ends instead of finding no token, which exits the process
        api: (path, opts = {}) => (watching ? api(path, { ...opts, env }) : Promise.reject(new Error('the scenario ended'))),
        async start() {
            const from = serverLog.length;
            server = spawn(process.execPath, ['server.mjs'], { cwd: REPO, env, stdio: ['ignore', 'pipe', 'pipe'] });
            server.on('exit', () => { server = null; });
            const s = server;
            s.stdout.on('data', d => { serverLog += d; });
            s.stderr.on('data', d => { serverLog += d; });
            await t.until('the server listens', () => serverLog.slice(from).includes('Homebase on'), { timeout: 15_000 });
            up = true;
        },
        // SIGTERM, as a reload or ship ends it: stream helpers keep running and the next start adopts them
        async stop() {
            const s = server;
            if (!s) {
                return;
            }
            up = false;
            const gone = new Promise(r => s.once('exit', r));
            s.kill('SIGTERM');
            await gone;
        },
        // SIGKILL: a crash; nothing is cleaned up (ask markers stay). withHelpers: the stream helpers' claudes die too (the Mac rebooted)
        async crash({ withHelpers = false } = {}) {
            const s = server;
            up = false;
            const gone = new Promise(r => s.once('exit', r));
            s.kill('SIGKILL');
            await gone;
            if (withHelpers) {
                t.killHelpers();
            }
            note('server', 'crashed');
            await t.start();
        },
        async restart({ withHelpers = false } = {}) {
            await t.stop();
            if (withHelpers) {
                t.killHelpers();
            }
            note('server', 'restarted');
            await t.start();
        },
        // SIGKILL to every stream helper's claude (they run detached, so they outlive a server)
        killHelpers() {
            let names = [];
            try { names = readdirSync(join(hb, 'streams')).filter(n => n.endsWith('.json')); } catch {}
            for (const n of names) {
                try { process.kill(-JSON.parse(readFileSync(join(hb, 'streams', n), 'utf8')).pid, 'SIGKILL'); } catch {}
            }
        },
        // Moves the clock forward in steps under the reaper's sleep gap (helpers.mjs SLEPT_MS, 5 min), letting the reaper and the
        // idle closer run after each; every(): what a page would do meanwhile (poll an open chat's transcript)
        async advance(ms, { every = null } = {}) {
            for (let done = 0; done < ms;) {
                const d = Math.min(4 * 60_000, ms - done);
                done += d;
                offset += d;
                writeFileSync(`${clock}.tmp`, String(offset));
                renameSync(`${clock}.tmp`, clock); // atomic: the server never reads it half written
                await sleep(100);
                await every?.();
                await sleep(3 * REAP_MS);
            }
        },
        // A git repo under HOME/repos with one commit (no origin: no forge is ever asked)
        repo(name = 'proj') {
            const r = join(home, 'repos', name);
            mkdirSync(r, { recursive: true });
            t.git(r, 'init', '-q', '-b', 'main');
            t.git(r, 'commit', '-q', '--allow-empty', '-m', 'init');

            return r;
        },
        // A main chat as Homebase runs one: the fake claude in tmux cc-<id8> on the private server, its first prompt answered
        async mainChat(cwd, { label = 'parent', prompt = 'hello', id = randomUUID(), tmux = `cc-${id.slice(0, 8)}`, fakeEnv = {} } = {}) {
            const vars = Object.entries(fakeEnv).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
            tmuxRun(['new-session', '-d', '-s', tmux, '-x', '200', '-y', '50', '-c', cwd, ...vars, process.execPath, FAKE, '--session-id', id, '--', prompt]);
            labels.set(id, label);
            await t.until(`${label} is listed`, async () => (await t.session(id))?.tmux === tmux);

            return { id, tmux, cwd };
        },
        tmux: tmuxRun,
        hasTmux: name => { try { tmuxRun(['has-session', '-t', `=${name}`]); return true; } catch { return false; } },
        send: (id, text) => t.api(`/api/send?id=${id}`, { method: 'POST', body: text }),
        // what a page's open chat polls: marks it viewed (and today re-opens a closed helper or idle-closed chat)
        view: async id => t.api(`/api/transcript?id=${id}&dir=${(await t.session(id)).dir}`),
        idleClosed: () => { try { return Object.keys(JSON.parse(readFileSync(join(hb, 'idle-closed.json'), 'utf8'))); } catch { return []; } },
        // whether a stream fake got a user message containing text (a typed send may carry Homebase's manual-mode note first)
        got: text => t.fakeLog().some(l => l.type === 'user' && String(l.message?.content).includes(text)),
        // fake claude processes started so far (each logs its command line first)
        launches: () => t.fakeLog().filter(l => l.args).length,
        git: (cwd, ...a) => execFileSync('git', ['-C', cwd, '-c', 'user.name=Test', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...a], { env, encoding: 'utf8' }),
        async startHelper(parent, { title = 'Do the thing', brief = 'sleep', label = 'helper' } = {}) {
            const h = await t.api(`/api/helpers/start?parent=${parent.tmux}&title=${encodeURIComponent(title)}`, { method: 'POST', body: brief });
            labels.set(h.id, label);

            return h;
        },
        sessions: () => t.api('/api/sessions'),
        session: async id => (await t.sessions()).find(s => s.id === id) ?? null,
        // helperView, without readHelper's "report read" (which a GET /api/helpers/<id> records, as `homebase helper read` does)
        helper: async id => (await t.api('/api/helpers?all=1')).find(h => h.id === id) ?? null,
        // `homebase helper wait`, as the parent chat runs it; resolves with the helpers it printed
        wait: (ids, opts = {}) => wait(ids, env, { every: 250, print: () => {}, get: id => t.api(`/api/helpers/${encodeURIComponent(id)}`), ...opts }),
        fakeLog: () => { try { return readFileSync(env.FAKE_LOG, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } },
        serverLog: () => serverLog,
        note,
        history: who => history.get(who) ?? [],
        // what the fake in tmux chat `id` got typed (a send, Homebase's own notes)
        typed: id => t.fakeLog().filter(l => l.id === id && l.typed).map(l => l.typed),
        // Steps after this are expected to fail on today's main: a later plan phase (docs/plans/rules-to-code.md) fixes them
        phase(n, why) {
            phase = { n, why };
            note('scenario', `expected to fail from here until phase ${n}: ${why}`);
        },
        check(ok, what) {
            if (!ok) {
                throw new StepFailed(what);
            }
            note('check', `ok: ${what}`);
        },
        // Polls fn until it returns something truthy; fails the step after timeout ms
        async until(what, fn, { timeout = 10_000, every = 200 } = {}) {
            const end = Date.now() + timeout;
            for (;;) {
                const v = await Promise.resolve().then(fn).catch(() => null);
                if (v) {
                    note('check', `ok: ${what}`);
                    return v;
                }
                if (Date.now() > end) {
                    throw new StepFailed(`timed out after ${timeout / 1000}s: ${what}`);
                }
                await sleep(every);
            }
        },
        // headless Chrome on this server's page (tests/browser/cdp.mjs); needs a built web/ (the islands)
        async browser() {
            const chrome = process.env.CHROME ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(p => { try { return realpathSync(p); } catch { return false; } });
            if (!chrome) {
                throw new Error('no Chrome found; set CHROME=/path/to/chrome');
            }
            try {
                realpathSync(join(REPO, 'web/dist'));
            } catch {
                throw new Error('build web first: (cd web && npm ci && npm run build)');
            }
            const debug = await freePort();
            browserProc = launchChrome(chrome, debug, join(dir, 'profile'));
            const page = await connect(debug);

            return page;
        },
        async close() {
            watching = false;
            if (browserProc) {
                try { process.kill(-browserProc.pid, 'SIGKILL'); } catch {}
            }
            await t.stop().catch(() => {});
            t.killHelpers();
            try { tmuxRun(['kill-server']); } catch {}
            rmSync(join(process.env.TMUX_TMPDIR ?? '/tmp', `tmux-${process.getuid()}`, socket), { force: true }); // the socket file stays behind
            rmSync(dir, { recursive: true, force: true });
        }
    };

    // the watcher: every listed chat with a label, and every registered helper
    (async () => {
        while (watching) {
            if (up) {
                try {
                    const [list, hs] = await Promise.all([t.sessions(), t.api('/api/helpers?all=1')]);
                    for (const [id, label] of labels) {
                        const s = list.find(x => x.id === id), h = hs.find(x => x.id === id);
                        const bits = [h && `helper ${h.status}${h.done ? ' (done)' : ''}${h.closedReason ? `, ${h.closedReason}` : ''}`,
                            s ? `chat ${s.status}${s.asking ? ', asking' : ''}${s.question ? ` "${s.question}"` : ''}${s.helper?.closed ? ', closed' : ''}` : 'no chat row'];
                        note(label, bits.filter(Boolean).join(' · '));
                    }
                } catch (e) {
                    note('server', e.unreachable ? 'down' : `error: ${e.message.split('\n')[0]}`);
                }
            }
            await sleep(250);
        }
    })();

    await t.start();

    return t;
}

// Which GitHub account a repo's gh calls run as. The work account is the user's own gh login (GITHUB_TOKEN); personal
// repos (origin via the configured SSH host alias, or owned by the configured owner) run as the keychain token instead.
// The token lives in memory only: it reaches the gh child through its env and nowhere else, and errors are scrubbed.
import { readFileSync, renameSync, existsSync } from 'node:fs';
import { writeFile, rename, mkdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { homedir } from 'node:os';
import { join, basename, dirname } from 'node:path';

const run = promisify(execFile);

// owner '' = the login of gh's own account; keychainService '' = no keychain token, gh runs as it is signed in; sshHost github.com = no alias.
export const DEFAULTS = { owner: '', keychainService: '', sshHost: 'github.com', baseDir: '~/Projects', private: true };
const CONFIG_FILE = () => join(process.env.HOMEBASE_DIR ?? join(homedir(), '.claude', 'homebase'), 'config.json');
const SAFE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/; // owner, service and host end up in argv and an ssh URL
export const TOKEN_TTL_MS = 600_000;
const CONFIG_TTL_MS = 30_000;
const KEYCHAIN_TIMEOUT_MS = 10_000;

export const repoPaths = new Map(); // repo name -> { host, path }, from the origin URL

// File values override the defaults, key by key; a value of the wrong type or an unsafe string is an error, not ignored.
export function mergeConfig(file) {

    const given = file?.newProject ?? {};
    const c = { ...DEFAULTS };
    for (const k of Object.keys(DEFAULTS)) {
        if (given[k] === undefined) {
            continue;
        }
        if (typeof given[k] !== typeof DEFAULTS[k] || (k !== 'baseDir' && given[k] !== '' && typeof given[k] === 'string' && !SAFE.test(given[k]))) {
            throw Object.assign(new Error(`config.json: newProject.${k} is not valid`), { status: 500 });
        }
        c[k] = given[k];
    }
    c.baseDir = c.baseDir.replace(/^~(?=\/|$)/, homedir());

    return c;
}

// A data file that can't be parsed is moved to <file>.bak with one log line, and the caller goes on without it (`then`).
export function keepAside(file, reason, then) {

    console.error(`${basename(file)} is corrupt (${reason}); ${then}, kept ${file}.bak`);
    try {
        renameSync(file, `${file}.bak`);
    } catch {}
}

// Writes data as JSON to file (0600, its folder made): one write per file at a time, in call order, each of the snapshot taken
// at the call, so two saves racing each other leave the newer one. The temp name holds the pid: an old server mid-reload saves too.
const writing = new Map();
export function saveJson(file, data) {

    const json = JSON.stringify(data);
    const next = (writing.get(file) ?? Promise.resolve()).catch(() => {}).then(async () => {
        const tmp = `${file}.${process.pid}.tmp`;
        await mkdir(dirname(file), { recursive: true });
        await writeFile(tmp, json, { mode: 0o600 });
        await rename(tmp, file);
    });
    writing.set(file, next);

    return next;
}

// The parsed config.json, or undefined when there is none or it is no JSON (truncated, empty, a folder): that one is set aside.
export function readConfigFile(path = CONFIG_FILE()) {

    try {
        return JSON.parse(readFileSync(path, 'utf8'));
    } catch (e) {
        if (e.code !== 'ENOENT') {
            keepAside(path, e.message, 'using the defaults');
        }
    }

    return undefined;
}

// For doctor: [what is wrong with config.json, what to do], or null. Reads only; the server is what sets a bad file aside.
export function configProblem(path = CONFIG_FILE()) {

    try {
        JSON.parse(readFileSync(path, 'utf8'));
    } catch (e) {
        if (e.code !== 'ENOENT') {
            return [`${path} is not valid JSON`, `Homebase starts with the defaults and moves it to config.json.bak; fix or delete it`];
        }
    }

    return existsSync(`${path}.bak`) ? [`${path}.bak is a config.json Homebase could not read`, 'it runs on the defaults; fix the file and rename it back, or delete it'] : null;
}

export const loadConfig = (path = CONFIG_FILE()) => mergeConfig(readConfigFile(path));

// The config for forge calls, re-read every 30 s; null when it is invalid, which leaves every repo on the work account.
// links: the file's top-level `links` (project -> [repo URL]), kept apart from the newProject settings.
let config = { at: 0, value: null, links: {} };
function forgeConfig() {

    if (Date.now() - config.at > CONFIG_TTL_MS) {
        try {
            const file = readConfigFile();
            config = { at: Date.now(), value: mergeConfig(file), links: cleanLinks(file?.links) };
        } catch {
            config = { at: Date.now(), value: null, links: {} };
        }
    }

    return config.value;
}

// project -> [string]; anything else in the `links` key is ignored.
export function cleanLinks(links) {

    const out = {};
    for (const [project, urls] of Object.entries(links && typeof links === 'object' && !Array.isArray(links) ? links : {})) {
        out[project] = Array.isArray(urls) ? urls.filter(u => typeof u === 'string') : [];
    }

    return out;
}

// The extra repos { host, path } linked to a project in config.json; parse is repoPath. Entries that are no repo URL, or
// whose host or path holds anything but plain name characters (they end up in gh/glab arguments), are ignored.
export function parseLinks(urls, parse) {

    const seen = new Set();

    return urls.map(parse).filter(r => {
        const ok = r && SAFE.test(r.host) && /^[\w.-]+(\/[\w.-]+)+$/.test(r.path) && !seen.has(`${r.host}/${r.path}`);
        ok && seen.add(`${r.host}/${r.path}`);
        return ok;
    });
}

export function linkedRepos(project, parse) {

    forgeConfig();

    return parseLinks(config.links[project] ?? [], parse);
}

// 'personal' or 'work' for a repo { host, path }; GitLab hosts are always work.
export function accountOf(repo, cfg = forgeConfig()) {

    const owner = repo?.path?.split('/')[0]?.toLowerCase();
    const personal = cfg?.keychainService && !/gitlab/.test(repo.host)
        && ((repo.host === cfg.sshHost && cfg.sshHost !== 'github.com') || (owner && owner === cfg.owner.toLowerCase()));

    return personal ? 'personal' : 'work';
}

// The keychain token of a service, read at most once per ttl (concurrent callers share the read; failures are never kept).
// ttl 0 always reads fresh.
const tokens = new Map(); // service -> { at, pending }
export function readToken(service, exec = run, ttl = TOKEN_TTL_MS) {

    const hit = tokens.get(service);
    if (ttl && hit && Date.now() - hit.at < ttl) {
        return hit.pending;
    }

    const pending = exec('security', ['find-generic-password', '-s', service, '-w'], { timeout: KEYCHAIN_TIMEOUT_MS }).then(({ stdout }) => {
        const token = stdout.trim();
        if (!token) {
            throw new Error('empty');
        }

        return token;
    }).catch(() => {
        tokens.delete(service);
        throw new Error(`could not read keychain item "${service}"`);
    });
    if (ttl) {
        tokens.set(service, { at: Date.now(), pending });
    }

    return pending;
}

// The keychain token for a config, or null when it names no keychain item (gh then runs as it is signed in).
export const tokenFor = (cfg, exec = run, ttl = 0) => (cfg.keychainService ? readToken(cfg.keychainService, exec, ttl) : Promise.resolve(null));

// process.env, with the token as GH_TOKEN (and no GITHUB_TOKEN) when there is one.
export function ghEnv(token) {

    if (!token) {
        return process.env;
    }
    const env = { ...process.env, GH_TOKEN: token };
    delete env.GITHUB_TOKEN;

    return env;
}

// The GitHub owner: the configured one, else the login gh is signed in as (cached once found).
let detected = null;
export async function resolveOwner(cfg, exec = run) {

    if (cfg.owner) {
        return cfg.owner;
    }
    if (!detected) {
        const token = await tokenFor(cfg, exec).catch(() => null);
        try {
            detected = (await exec('gh', ['api', 'user', '--jq', '.login'], { env: ghEnv(token), timeout: KEYCHAIN_TIMEOUT_MS })).stdout.trim();
        } catch {}
    }
    if (!SAFE.test(detected ?? '')) {
        detected = null;
        throw Object.assign(new Error('Could not find your GitHub login: run `gh auth login` or set newProject.owner in config.json'), { status: 502 });
    }

    return detected;
}

export const scrub = (s, token) => (token ? String(s).split(token).join('[token]') : String(s));

// Runs gh for a repo as its account and returns { stdout }. A personal repo gets GH_TOKEN and no GITHUB_TOKEN; when the
// keychain can't be read the call runs as today and, if it fails, the keychain error leads its message.
export async function ghRun(repo, args, opts = {}, exec = run) {

    const cfg = forgeConfig();
    let token = null, keychainError = null;
    if (accountOf(repo, cfg) === 'personal') {
        try {
            token = await readToken(cfg.keychainService, exec);
        } catch (e) {
            keychainError = e;
        }
    }

    try {
        if (!token) {
            return await exec('gh', args, opts);
        }

        return await exec('gh', args, { ...opts, env: ghEnv(token) });
    } catch (e) {
        for (const k of ['message', 'stderr', 'stdout', 'cmd']) {
            if (typeof e[k] === 'string') {
                e[k] = scrub(e[k], token);
            }
        }
        if (keychainError) {
            e.message = `${keychainError.message}; ${e.message}`;
        }
        throw e;
    }
}

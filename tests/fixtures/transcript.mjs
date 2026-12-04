// Writes the transcript entries Homebase's turnState reads (server/turns.mjs) the way Claude Code does, for the fake claudes:
// $HOME/.claude/projects/<slug of cwd>/<id>.jsonl. Timestamps and the file's mtime follow the test clock (HOMEBASE_CLOCK_OFFSET_FILE),
// so a server whose clock a scenario moved forward sees the write as fresh.
import { appendFileSync, mkdirSync, readFileSync, utimesSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';

export const clockNow = (file = process.env.HOMEBASE_CLOCK_OFFSET_FILE) => {
    let offset = 0;
    try {
        offset = file ? Number(readFileSync(file, 'utf8')) || 0 : 0;
    } catch {}

    return Date.now() + offset;
};

export const projectDir = cwd => join(homedir(), '.claude', 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'));

// The session id a claude command line names (--session-id or --resume), else null.
export const idOf = args => args[args.findIndex(a => a === '--session-id' || a === '--resume') + 1] ?? null;

// entrypoint: 'cli' for a terminal Claude (tmux), 'sdk-cli' for `claude -p` (the stream driver).
export function transcript(id, cwd, entrypoint) {

    const dir = projectDir(cwd), path = join(dir, `${id}.jsonl`);
    let gitBranch = 'main'; // the folder's branch, as Claude Code records it
    try {
        gitBranch = execFileSync('git', ['-C', cwd, 'rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || gitBranch;
    } catch {}
    let last = null;
    const write = e => {
        mkdirSync(dir, { recursive: true });
        const at = clockNow(), uuid = randomUUID();
        appendFileSync(path, `${JSON.stringify({ parentUuid: last, isSidechain: false, cwd, sessionId: id, entrypoint, version: '2.1.322', gitBranch, uuid, timestamp: new Date(at).toISOString(), ...e })}\n`);
        utimesSync(path, new Date(at), new Date(at));
        last = uuid;
    };

    return {
        path,
        user: text => write({ type: 'user', origin: { kind: 'human' }, promptSource: 'typed', turnPosition: { promptIndex: 1, turnIndex: 1 }, message: { role: 'user', content: text } }),
        said: text => write({ type: 'assistant', message: { model: 'claude-sonnet-5-5', role: 'assistant', content: [{ type: 'text', text }] } }),
        end: () => write({ type: 'system', subtype: 'turn_duration', durationMs: 1000 }),
        interrupted: () => write({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] } }),
        // a reply in Homebase's format (topic line and TLDR), then the turn's end
        reply(text) {
            this.said(`**▸ Fake reply**\n\n${text}\n\n**TLDR:** ${text}`);
            this.end();
        }
    };
}

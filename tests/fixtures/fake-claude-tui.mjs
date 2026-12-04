#!/usr/bin/env node
// Stand-in for an interactive `claude` in a tmux pane (tests/scenarios, never the real claude). It draws Claude's input box, so
// Homebase's send (server/control.mjs) can type into it, and per typed line writes the transcript entries turnState reads
// (tests/fixtures/transcript.mjs) plus Claude Code's registry file ~/.claude/sessions/<pid>.json (which tmux it runs in, busy or idle).
// Each turn stays open FAKE_TURN_MS (default 300) ms, then replies. A prompt after `--` is the first turn, as for `claude -- "<prompt>"`.
// Everything typed is appended to $FAKE_LOG when set. A `-p … stream-json` command line (a stream helper) runs fake-claude-stream.mjs
// instead, so one HOMEBASE_CLAUDE_BIN serves both drivers.
import { appendFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { transcript, idOf, clockNow } from './transcript.mjs';

const args = process.argv.slice(2);
const id = idOf(args);
if (args.includes('stream-json')) {
    await import('./fake-claude-stream.mjs');
} else if (!id) {
    console.log(`fake claude ${args.join(' ')}`); // no session to play
    setInterval(() => {}, 1e9);
} else {
    const t = transcript(id, process.cwd(), 'cli');
    const reg = join(homedir(), '.claude', 'sessions', `${process.pid}.json`);
    const tmuxName = process.env.FAKE_TMUX ?? `cc-${id.slice(0, 8)}`;
    const startedAt = clockNow();
    let box = '', busy = false;
    const queue = [];

    const register = () => {
        mkdirSync(join(homedir(), '.claude', 'sessions'), { recursive: true });
        writeFileSync(reg, JSON.stringify({ pid: process.pid, sessionId: id, cwd: process.cwd(), tmux: `${tmuxName}:@0.%0`, status: busy ? 'busy' : 'idle', startedAt, entrypoint: 'cli' }));
    };
    const draw = () => {
        const rule = '─'.repeat(60);
        process.stdout.write(`\x1b[2J\x1b[H${busy ? '✻ Working… (esc to interrupt)\r\n' : ''}\r\n${rule}\r\n❯ ${box}\r\n${rule}\r\n  ? for shortcuts\r\n`);
    };
    const turn = () => {
        if (busy || !queue.length) {
            return;
        }
        const text = queue.shift();
        busy = true;
        t.user(text);
        register();
        draw();
        setTimeout(() => {
            t.reply(`echo ${text}`);
            busy = false;
            register();
            draw();
            turn();
        }, Number(process.env.FAKE_TURN_MS ?? 300));
    };

    const dash = args.indexOf('--');
    if (dash >= 0 && args[dash + 1]) {
        queue.push(args[dash + 1]);
    }
    register();
    process.on('exit', () => rmSync(reg, { force: true }));
    for (const sig of ['SIGTERM', 'SIGHUP', 'SIGINT']) {
        process.on(sig, () => process.exit(0));
    }
    process.stdin.setRawMode?.(true);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', d => {
        for (const ch of d) {
            if (ch === '\r' || ch === '\n') {
                if (box.trim()) {
                    if (process.env.FAKE_LOG) {
                        appendFileSync(process.env.FAKE_LOG, `${JSON.stringify({ id, typed: box })}\n`);
                    }
                    queue.push(box);
                }
                box = '';
            } else if (ch === '\x7f' || ch === '\b') {
                box = box.slice(0, -1);
            } else if (ch === '\x1b' || ch === '\x03') {
                box = ''; // Esc clears; an interrupt of a fake turn is not modelled
            } else if (ch >= ' ') {
                box += ch;
            }
        }
        draw();
        turn();
    });
    draw();
    turn();
}

// Claude Code Stop hook (passed with --settings to chats Homebase starts): blocks a reply that lacks its topic line, TLDR or
// the question behind "needs you", once per reply. Logic: server/replylint.mjs.
import { readFileSync } from 'node:fs';
import { lintDecision } from '../server/replylint.mjs';

process.umask(0o077);
try {
    const out = lintDecision(JSON.parse(readFileSync(0, 'utf8')));
    if (out) {
        process.stdout.write(JSON.stringify(out));
    }
} catch {}

process.exit(0);

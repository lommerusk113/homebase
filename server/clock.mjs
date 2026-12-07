// Test-only clock (tests/scenarios): with HOMEBASE_CLOCK_OFFSET_FILE set, Date.now() and new Date() add the milliseconds that file
// holds, so a scenario can move time forward without waiting. Unset (always, outside tests), nothing changes.
// Imported first by server.mjs, so every module's Date (and the defaults that capture Date.now) is the clocked one.
import { readFileSync } from 'node:fs';

const file = process.env.HOMEBASE_CLOCK_OFFSET_FILE;
if (file) {
    const Real = Date;
    let readAt = 0, offset = 0;
    const now = () => {
        const t = Real.now();
        if (t - readAt > 50) { // ponytail: re-read at most every 50 ms; a test waits longer than that after moving the clock
            readAt = t;
            try {
                offset = Number(readFileSync(file, 'utf8')) || offset; // an empty read is a write in flight: keep the last offset, never jump back
            } catch {
                // unreadable for now: keep the last offset
            }
        }

        return t + offset;
    };
    globalThis.Date = class extends Real {
        constructor(...args) {
            if (args.length) {
                super(...args);
            } else {
                super(now());
            }
        }

        static now() {
            return now();
        }
    };
}

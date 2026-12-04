# Internals

Details the README leaves out because you do not need them to use Homebase.

## Startup dialogs

A blocking startup dialog in a `cc-*` tmux session, other than the trust dialog Homebase answers itself (README, "New project"), shows in the chat with its options as buttons (and the `tmux attach` hint); clicking one selects it in the terminal, and the message box refuses to send while it is up.

## Slash commands that open a panel

A slash command typed in the chat that opens a Claude Code panel (`/usage`, `/status`, `/config`, `/help`, `/model` with no argument…) has its panel read and closed with Esc, and the panel's text shows under the command; a picker's choice is made in the terminal or by typing the command with its argument. What a command prints (`/context`, `/model opus`) shows the same way. `/exit`, `/quit`, `/login` and `/logout` are refused, and a panel Esc won't close refuses sends until you close it (Stop, or the terminal).

## Helpers on stream-json

Helpers are not in tmux: `server/stream.mjs` owns one `claude -p` stream-json child each (protocol, flags and gotchas: `docs/spike-stream-json.md`). What differs from a pane:

* **State** comes from lines, not from scraping: an open turn (a user line sent, no `result` yet) is working, a `result` idles it, a `can_use_tool` request is asking, `system/status compacting` until `compact_boundary` is compacting. A message sent while a turn runs goes with `"priority":"later"`, so it waits for the next turn instead of folding into the running one; all messages queued during a turn run together as the next turn with one `result`, so a `result` leaves at most one open turn. `liveness.mjs` `chatState` puts that on the row; everything else (feed, topic, TLDR, files) still comes from the transcript.
* **Questions**: the request is also written as the `hooks/asking.mjs` marker (`asking/<id>.json`), so `turns.mjs`, push and the card see an AskUserQuestion or permission as before. `/api/question?tmux=cc-<id8>` answers from the pending request instead of a pane: Yes/No for a tool, one AskUserQuestion question per call with all answers sent after the last, "Chat about this" and typed text deny it. A `result` or the child's exit clears whatever was pending.
* **Step in** (`homebase helper tmux`, POST `/api/helpers/tmux`): two writers on one session are untested, so the child is stopped first, only while idle, then `claude --resume` runs in tmux `cc-<id8>`. A helper with a tmux session goes through tmux for everything (`liveness.mjs` `processOf` says `stepped-in`); when it is gone the next send resumes the stream child. No registry flag: the running tmux session is the switch.
* **Noise**: `SessionStart` hooks print kilobytes of `system/hook_started` and `hook_response` lines in `-p` mode, and `rate_limit_event` and `thinking_tokens` lines come between events; `parseLine` drops them (and the login shell's banner) before anything is parsed or kept.
* **Restart**: children are piped, so a server restart ends them (with tmux they survived). `open-turns.json` (Homebase dir) holds the ids with an open turn, set on a sent user line and cleared on the `result` that leaves no turn open. Reload (`/api/server/reload`, before the new process is spawned, so no two writers) and SIGTERM/SIGINT call `stream.mjs` `shutdown`: interrupt the children mid-turn, close stdin, kill after 3 s; the interrupt's `result` does not clear the record for a child the shutdown ended (`c.keep`, also when the line is read after its exit). A reload during `resumeOpen` leaves the ids it has not resumed recorded, and `send` checks `closing` after its tmux check, so no child starts once a shutdown began. A stream helper with no child never reads as working: while `open-turns.json` records it `chatState` says working (its resume is under way, so it is never done meanwhile), else `working` becomes `stopped` and `/api/transcript` says not working (`childless`). `resumeOpen` at start resumes each recorded, open helper through `send` with a fixed carry-on message. If a reload fails and the old server keeps running, interrupted helpers wait for the next send or start.
* **Not covered**: slash commands other than `/compact` (they need the terminal), token streaming (`--include-partial-messages`), re-attaching to a child that outlived the server (there is none: a restart ends them and resumes them).

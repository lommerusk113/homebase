# Spike: drive helpers with `claude -p` stream-json instead of tmux

Question: can Homebase spawn `claude -p --input-format stream-json --output-format stream-json` directly (no npm dependency) and get everything the tmux pane gives us today?
Verdict: **go**, with the gotchas below.

Tested with Claude Code 2.1.332, `--model haiku`, a throwaway dir, fresh session ids. The runnable proof is `scripts/spike-stream-json.mjs <scenario> <dir> [sessionId]` (scenarios `init perm ask interrupt compact queue queue-later resume`); it prints every line sent (`→`) and received (`←`).
Protocol source: `@anthropic-ai/claude-agent-sdk` 0.3.332 (`sdk.d.ts` types `SDKControlRequest`, `SDKControlResponse`, `SDKControlPermissionRequest`; `sdk.mjs` shows the CLI flags it passes). Not added to the repo.

## Protocol in four lines

```
claude -p --input-format stream-json --output-format stream-json --verbose --model haiku --permission-prompt-tool stdio [--session-id <uuid> | --resume <id>]
→ {"type":"user","message":{"role":"user","content":"text"},"parent_tool_use_id":null}
→ {"type":"control_request","request_id":"<uuid>","request":{"subtype":"initialize"|"interrupt"|...}}   ← {"type":"control_response","response":{"subtype":"success","request_id":"<same>","response":{...}}}
← {"type":"control_request","request_id":"<cli id>","request":{"subtype":"can_use_tool",...}}           → {"type":"control_response","response":{"subtype":"success","request_id":"<cli id>","response":{"behavior":"allow","updatedInput":{...}}}}
```

One JSON object per line. `--verbose` is required for stream-json output. `--permission-prompt-tool stdio` is what makes permission asks and `AskUserQuestion` arrive as `can_use_tool` requests. A turn ends with a `{"type":"result",...}` line.

## Results

| # | Question | Works | Evidence |
|---|---|---|---|
| 1 | Control protocol over raw stdin/stdout | **Yes** | `→ {"type":"control_request","request_id":"ed17…","request":{"subtype":"initialize"}}` then `← {"type":"control_response","response":{"subtype":"success","request_id":"ed17…","response":{"commands":[…],"models":[…],"pid":…,"current_permission_mode":…}}}`, then a user line gives `system/init` (with `session_id`, `tools`), `assistant` `"pong"`, `result`. A plain turn also works with no initialize at all (piped one user line, got init, `"text":"pong"`, result). |
| 2 | Resume own session by id in a 2nd run | **Yes** | Run 1 `--session-id 11111111-…0001` replied `pong`. Run 2 `--resume 11111111-…0001`, asked "what word did I ask you to reply with" → `"pong"`. Same `session_id` in the lines. |
| 3a | Permission prompt as data, answer works | **Yes** | `← {"type":"control_request","request_id":"e250…","request":{"subtype":"can_use_tool","tool_name":"Bash","input":{"command":"touch spike-file && ls",…},"permission_suggestions":[…],"tool_use_id":"toolu_…"}}` → `{"type":"control_response","response":{"subtype":"success","request_id":"e250…","response":{"behavior":"allow","updatedInput":<input>}}}` → tool ran, `tool_result` `spike-file`. |
| 3b | `AskUserQuestion` as data, answer works | **Yes** | `← can_use_tool` with `"tool_name":"AskUserQuestion","input":{"questions":[{"question":"Which colour?","options":[{"label":"Red"},{"label":"Blue"}],…}]},"requires_user_interaction":true` → answer `{"behavior":"allow","updatedInput":{<same input>,"answers":{"Which colour?":"Blue"}}}` → `tool_result` `Your questions have been answered: "Which colour?"="Blue"`, model said "You picked **Blue**". |
| 4 | Interrupt mid-turn | **Yes** | While `python3 …sleep(60)` ran: `→ {"subtype":"interrupt"}` → `← control_response {"still_queued":[]}`, tool_result "The user doesn't want to proceed…", `← user text "[Request interrupted by user]"`, `result` with `stop_reason:"tool_use"`. The next user message (`alive`) ran a normal turn. |
| 5 | `/compact` runs, `compact_boundary` comes back | **Yes** | `→ user "/compact"` → `← system status "compacting"` → `← system status null, compact_result:"success"` → `← system compact_boundary {"compact_metadata":{"trigger":"manual","pre_tokens":41367,"post_tokens":13053,"duration_ms":5651}}` → summary `user` line, `<local-command-stdout>Compacted </local-command-stdout>`, `result`. There is no `assistant` line for a compaction. |
| 6a | Message sent mid-turn | **Yes, folded in** | Sent a 2nd user line while Bash ran: no second turn, only one `result`; the tool result and the new message landed in the same turn, the model answered only `second-done` (it skipped `first-done`). With `"priority":"later"` on the line it queued as its own turn: `first-done` then `second-done`, two `result` lines. |
| 6b | Message during a compaction | **Yes, handled after** | `→ /compact`, `← status "compacting"`, `→ user "What number did I ask you to remember?"` sent at that moment → compaction finished (`compact_boundary`), then `← assistant "4242"` and its own `result`. The answer came from the summary. |
| 7 | Resume stream-json session in tmux, and back | **Yes both ways** | `claude --resume 11111111-…0001` in a private tmux server showed the two stream-json turns in the scrollback and answered `pong` for the earlier question. Added a turn there (`Remember the word kiwi`), `/exit`, then `--resume` in stream-json: the model answered "Kiwi…". Transcripts are the same store, nothing to convert. |

## Gotchas

* **Plain `echo`/read-only commands never ask**: the permission engine auto-allows them (`tool_result_meta.permission_decision.source:"config"`), so a `can_use_tool` test needs a mutating command (`touch`). Same rules as today, so existing allow rules in settings still apply.
* **`AskUserQuestion` is a deferred tool**: the model first calls `ToolSearch select:AskUserQuestion` (auto-allowed), then the ask arrives. Nothing to do on our side.
* **User hooks run in `-p` mode**: `SessionStart` hooks produce big `system/hook_started` and `hook_response` lines (context text, kilobytes). Filter by `type`/`subtype`; do not log them raw.
* **Mid-turn messages are folded into the running turn by default**: that matches "typing while the agent works" in the pane. Use `"priority":"later"` for a real queue; `interrupt` has `cancel_queued` to drop queued ones (`still_queued` lists what survived).
* **Event lines are verbose**: `assistant` lines carry full `usage`/`signature` blobs; `rate_limit_event` and `thinking_tokens` lines appear between. Add `--include-partial-messages` only if token streaming is wanted (untested).
* **Interrupt during a tool shows up as a rejection**: the tool_result says "user doesn't want to proceed" plus `[Request interrupted by user]`; there is no distinct error type to match on besides that text and `result.stop_reason`.
* **Permission denial format** (`{"behavior":"deny","message":"…"}`) is from the SDK types, not run here.
* **Trust dialog**: interactive `claude` asks to trust a new folder; `-p` does not. The tmux test accepted it for the throwaway dir, which adds one trust entry in the user's Claude config for that dir.
* **Not tested**: killed process mid-prompt then re-attach (initialize returns `pending_permission_requests` for exactly this), `--bare`/hook suppression, `--include-partial-messages`, cost of keeping a process per idle helper.

## Go / no-go for migrating helpers

**Go.** Every item the helper flow needs (send, resume, permission and question prompts as structured data, interrupt, compact, queueing) works with no dependency, and the transcript is shared with interactive `claude`, so a user can still step into a helper in tmux via `--resume` (only when the stream-json process is not running, two writers on one session is untested).
What it buys: no pane scraping for asking/idle/working state; prompts and `result` are explicit events.
Suggested next step: a small `server/` module that owns one child per helper, parses lines by `type`, maps `can_use_tool` to the existing asking UI and `result` to idle, and keeps tmux as a fallback until a few real helpers have run on it.

## Key Decisions

* Spawn `claude` directly with the flags the Agent SDK uses; read the SDK source for the format, do not depend on it.
* Answer `AskUserQuestion` through `can_use_tool` with `updatedInput.answers`, not a separate channel.
* Considered but skipped: `--include-partial-messages` streaming, deny-path run, crash/re-attach test, two simultaneous writers on one session (all outside the time-box).

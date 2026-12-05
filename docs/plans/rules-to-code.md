# Stop guessing: one owner per state, the user alone moves the view

Consolidated issue from the 2026-12-04 fix round. Study of `main` at 5625b43; line numbers are from it.
Target path when landed: `docs/plans/rules-to-code.md`.

## Problem

Thirteen fixes landed today (cbfe500 c0b41d0 cc72447 67c504f 84871ce 1a09dc2 725d7be cde5b8b 04c2596 772a8a6 b8592a3 5625b43 9e36912).
Each fixed a symptom where it showed: one reader of a state, one caller of a view switch.
They are mostly one problem seen from different angles:

* **Several places decide the same fact.** Whether a helper or chat is alive, asking, done or idle is computed in the transcript reader, the stream overlay, the ask marker, the reaper, the idle closer, the board nesting, the CLI's `wait`, and on the client. Each fix taught one of them about a case the others already knew, or didn't.
* **The view moves without the user.** Actions (Review, Start issue, Start feature, New project, row buttons) and polls change which chat is open. Three of today's fixes removed such switches one caller at a time, and more remain.
* **Free text places rows.** Reply wording (`needs you`, `Waiting on you`, `#N` in a prompt) decides groups and links. Agents follow the rules file by hand, so wording drift reads as state.

## Root causes, by group

### G1. Process liveness has no owner

| Commit | Symptom | Patched at |
|---|---|---|
| cc72447 | Helper waiting on you reaped when its parent was idle-closed | `helpers.mjs:319` grew a status allowlist |
| 1a09dc2 | Any helper reaped as "parent gone" while the parent was idle-closed | `helpers.mjs:316` `!isIdleClosed(h.parent) && !isIdleClosed(parent?.id)` |
| 67c504f | Helper with no process showed "Asks a question" | `sessions.mjs` `attachStream` clears `asking` when the stream child is gone |
| 5625b43 | Headless helper died at reload but showed working | `attachStream` `working → stopped`; `'stopped'` added to `done` (`helpers.mjs:280`); `nestHelpers` `failed` gains `interrupted`; `stream.mjs` `c.keep` |
| 04c2596 | Re-opened or on-screen helper reaped as idle at once | `helpers.mjs:313` `quiet` gained `reopenedAt` and `viewedAt` |

What is going on: "is a Claude process running for this session, and in which state?" has five sources with different clocks:
* the tmux live set (`liveTmux`),
* Claude Code's registry (`liveSessions`, `closedSession` judges `sdk-cli` only after `TURN_STALE_MS`),
* the stream children (`stream.mjs` `children`),
* `idle-closed.json`,
* the helper registry's `closedAt`.

Each consumer (`helperView` `helpers.mjs:273`, `attachStream` `sessions.mjs:861`, `reapDecisions` `helpers.mjs:301` plus its second opinion at `:356`, `idle.mjs` `keptOpen`, `nestHelpers`, `bin/homebase.mjs` `wait` with its `seen` set) combines a different subset.

**Owner:** one `processOf(id) → 'running' | 'stepped-in' | 'idle-closed' | 'closed' | 'gone'` plus one pure `chatState(session, process, now) → { status, done, waits, why }` in a new `server/liveness.mjs`. `sessions()` calls it once per session and stores the result on `s`. Everything else reads `s.state`, never the raw facts.

**Redundant once it does:**
* Delete the "parent gone" reap rule entirely (`helpers.mjs:316-319`, with the allowlist from cc72447 and the double `isIdleClosed` from 1a09dc2). Any parent can be resumed from its transcript, so the parent's liveness never decides a helper's fate. A helper closes only on its own idle or wait rules.
* The two `attachStream` overrides (67c504f, 5625b43): `chatState` sees a stream helper with no child as `stopped` directly.
* The hand-kept `done` list (`helpers.mjs:280`), the `failed` derivation in `nestHelpers`, and the `wait` `seen` heuristics. `wait` trusts `done`.
* The reaper's second opinion (`helpers.mjs:356`): `chatState` already has the child's state.
* `reopenedAt`/`viewedAt` (04c2596) stay as inputs, moved into the one quiet-time function, shared with `idle.mjs:85`.

### G2. Ask state is a file nobody owns

| Commit | Symptom | Patched at |
|---|---|---|
| 67c504f | Stale marker without a process | `attachStream` (stream helpers only) |
| 84871ce | Headless AskUserQuestion showed as a permission prompt; no buttons on its row | `hooks/asking.mjs:36` special case; new `useRowQuestion.ts` client fetch |
| cbfe500 | Closed helper still in Needs you | client `waiting.ts:4` `!s.helper?.closed` |

What is going on: `asking/<id>.json` is written by the hook and by `stream.mjs mark()`. It is cleared on Stop, UserPromptSubmit and PostToolUse, by stream `stop()`, and overridden by `attachStream`. A tmux chat killed while asking keeps its marker forever. Whether something "waits on you" is then decided on the client (`waitsOnYou`) from `asking`, `needsYou`, `status` and `helper.closed`.

**Owner:** `chatState` again. A marker counts only while `processOf` is `running` and the marker is newer than that process's start. The server publishes `s.waits: null | { kind: 'question' | 'permission' | 'reply', question, options }`.

**Redundant once it does:**
* `waitsOnYou` becomes `s.waits != null`, which drops cbfe500's client clause.
* `attachStream`'s asking clear (67c504f).
* `useRowQuestion`'s second fetch can read `s.waits.options` (84871ce's hook special case stays: it is input parsing, not state).

### G3. "Closed" is a resource state shown as a user state

| Commit | Symptom | Patched at |
|---|---|---|
| 725d7be, cde5b8b | Closed helper couldn't be used without Re-open; a removed worktree or deleted branch blocked it | `autoReopen` at `server.mjs:567` (send) and `:776` (GET transcript) |
| 04c2596 | Re-opened helper reaped at once | see G1 |

What is going on: closing exists to free tmux, processes and worktrees, yet the user sees it ("Closed — Re-open it"). Re-open happens as a side effect of some entry points (send, a GET of the transcript) and not others (`/api/question`, step in). A GET that resumes processes also means an automatic view move (G4) starts Claude processes.

**Owner:** `helpers.mjs` `ensureOpen(id)`, called by every write path (send, answer, step in, Continue). The transcript GET stays read-only; opening a chat on screen only marks it viewed. Idle-closed main chats get the same treatment: `reopenChat` moves from `GET /api/transcript` (`server.mjs:780`) to `ensureOpen` on the first write.

**Redundant once it does:** the two `autoReopen` call sites and `reopenChat` in GET; the "Closed — Re-open" composer note for helpers whose worktree can be restored. The `reopenedAt` grace stays inside the one quiet-time function.

### G4. The view moves without a click

| Commit | Symptom | Patched at |
|---|---|---|
| c0b41d0 | Review switched to the review chat | `useReviews.ts` stopped calling `bindChat` |
| 772a8a6 | Start issue / Start feature switched chats | `useIssues.ts`, `useFeatureStart.ts` stopped calling `bindChat`/`focusChat` |
| 9e36912 | Chat opened from the board showed empty | `useDiffCounts.ts` throttled row diffs (`atMost(2)`); a fetch-priority symptom, kept as is |

Today's fixes removed three callers; the remaining ones are listed under UI movements below.

### G5. Free text places rows

| Commit | Symptom | Patched at |
|---|---|---|
| b8592a3 | Issue card "in progress" because a chat named `#N` | `IssueCard.vue:24` requires `work.key` |

What is going on: `web/src/lib/board.ts:28-37` `startingIssues` still makes a `#N · starting…` Doing row from any running or queued prompt naming `#N`. Other text sources set state too:
* `needs you` on the topic line (`summaries.mjs:9`),
* `Waiting on you` (`asks.mjs:34`),
* `askerFor`, which links an MR row to a chat's question by regex (`items.mjs:339-346`).

**Owner:** structured facts only.
* Issue → chat: the worktree `issueChat` already derives (`board.ts:40`), or the server's own Start-issue record.
* Waiting state: `homebase status`/MCP `set_waiting` (see the appendix).

**Redundant once it does:** `startingIssues`' prompt scan (keep only the Start-issue record), b8592a3's `key != null` guard, and the `askerFor` regex as the primary link.

## UI movements: every path that changes the open chat

`bindChat`/`focusChat` (`public/chat.js:82,94`) set what the pane shows; `store.set(bindKey())` makes it stick.

| # | Path | Trigger | Verdict |
|---|---|---|---|
| U1 | `pickChat` fallback `public/chat.js:26`, persisted by `refreshChat` `chat.js:314-316` | **No action.** The bound chat isn't in `visibleSessions()` (aged out, a poll with a short list, a project filter change, an id migration), so the most active master is shown *and saved as the binding* | **Move.** Must stay on the bound chat ("This chat isn't listed right now"), never persist a fallback |
| U2 | poll binds a starting chat, `public/app.js:360-365` | **No action** (a poll matches `state.starting`) | **Move** (set by U3/U4) |
| U3 | `findStarting` after a page reload, `app.js:285-297` | **No action** | **Move** |
| U4 | `hooks.projectCreated` `app.js:60-74` | Side effect of creating a project | Allowed only because the user just created it and asked for it; make it explicit (`select(id, 'created')`) |
| U5 | `chat.js:347` helper feed 404 → `focusChat(parent)` | **No action** | **Move.** Show "This helper's conversation is gone" in place |
| U6 | `followFocus` `chat.js:113-120` → a `/clear` successor | No action, same tmux conversation | Keep (same conversation, not another chat) |
| U7 | `useSentMarks.ts:175` row button (Continue, Fix…) `bindChat(x.sessionId)` | Side effect of a button meaning "do it", not "open" | **Move.** The row goes to Doing (rule 7); the pane stays |
| U8 | `useSentMarks.ts:97` action with an existing helper → `bindChat(out.id)` | Side effect | **Move**, same |
| U9 | `openLinkedChat` `app.js:96-117` (`?chat=`, `#chat=`) | User followed a link or a push notification | Keep (explicit) |
| U10 | Row click `list.js:17`, chat tabs `useChatHead.ts:128-137`, `useChatList.ts:42,49`, `useChatRows.ts:60,71`, step in `useStepIn.ts:22-24`, Check on it `useIssues.ts:81`, Open reviewer `ActionButton.vue:12`, notification click `app.js:206`, Back/Esc `chat.js:141-150`, Next `answered()` | Click or key | Keep |
| U11 | `showTab(savedTab)` at boot `app.js:389,464` | Restores the user's last tab | Keep |

Removed today: Review (c0b41d0), Start issue and Start feature (772a8a6).

**Rule, enforced in code:** only a user gesture selects a chat. Polls, server responses and action buttons update rows and never the pane.
* All selection goes through one `select(id, { by: 'click' | 'key' | 'link' | 'created' })` in `public/chat.js`; `bindChat`/`focusChat` become private to it.
* `pickChat` no longer persists a fallback. With nothing bound it may *show* the most active master, but saves nothing until the user picks.
* A unit test (`tests/unit/web.mjs`) scans `public/*.js` and `web/src/**` for `select(`/`bindChat(`/`focusChat(` call sites and fails on any outside an allowlist of click, key and link handlers. A new auto-switch then breaks the build instead of reaching the user.

## Plan

Each phase ships alone; the biggest stability win comes first.

1. **Scenario harness and the first 5 scenarios** (see Test rounds). This locks today's behaviour before the refactors. Opus: cross-module.
2. **View rule (G4):** `select()`, U1/U2/U3/U5/U7/U8 removed, the allowlist test. Client only, small, and ends the "app jumps" class.
3. **Liveness owner (G1, G2)** (done): `server/liveness.mjs` with `processOf` + `chatState` + one quiet-time function, used by sessions, helpers, reaper, idle and `wait`. Delete the parent-gone reap rule and the patches listed under G1 and G2; `s.waits` replaces client `waitsOnYou`.
4. **Write paths re-open, reads don't (G3):** (done) `ensureOpen` on send, answer, step in and Continue; the GET transcript loses `autoReopen`/`reopenChat`.
5. **Server-delivered helper notices:** (done) when a helper's turn ends (`chatState.done`, or it starts waiting on you), the server sends the parent one note: `Helper "<title>" finished: <TLDR>` or `needs you`. It counts as Homebase's own note in the send log, deduped per reply id, and is held for an idle-closed parent until it is written to. This deletes the `wait` re-arm rules from `homebase-rules.md` (the local file is the user's to edit).
6. **Structured placement (G5):** issue rows only from the Start-issue record or worktree. MCP `bin/homebase-mcp.mjs` (stdio JSON-RPC, no deps, wired by `claudeLine --mcp-config`) with `helper_*`, `set_status`, `set_waiting`. Text parsing (`needs you`, `Waiting on you`, `askerFor`) is used only as a fallback for chats started without the MCP.
7. **Stop-hook reply lint** in Homebase's own `--settings` (`checks.mjs:53`): a missing TLDR or topic line, or a `needs you` with no question, is blocked once with the fix.

## Acceptance checks

* No `bindChat`/`focusChat`/`select` call outside the allowlist (unit test). A poll, a reload, Review, Start issue, Start feature, Continue and Fix never change the open chat or the saved binding (browser tests in `tests/browser/focus.test.mjs`, `work.test.mjs`).
* The bound chat missing from one poll leaves the pane on it; nothing is written to `chat:<project>`.
* `grep` finds `liveTmux`/`liveSessions`/stream `children`/`isIdleClosed` read only in `liveness.mjs` and their own modules.
* A helper is never closed because of its parent. Every helper state has exactly one `done` value, from `chatState`.
* A marker older than its process's start never shows a question; a closed helper never waits on you (server-side `s.waits`).
* `GET /api/transcript` starts no process (unit: no tmux `new-session`, no stream spawn during a GET).
* A helper finishing while its parent is idle-closed is in the parent's transcript as a Homebase note after the parent's next start. It is delivered once, also across a reload.
* A chat whose prompt names `#N` doesn't make an issue card or row "in progress"/"starting".
* Scenarios 1–5 green; `node test.mjs`, browser suite and types green per phase.

## Test rounds

**Reuse**
* `tests/unit/http.mjs:89-100` `start()`: the real `server.mjs` on a free port with temp `HOME`/`HOMEBASE_DIR`, `HOMEBASE_CODE_DIR`, `HOMEBASE_TMUX_SOCKET`, `HOMEBASE_CLAUDE_BIN`.
* `tests/fixtures/fake-claude-stream.mjs`: scripted `ask`/`question`/`sleep`/`/compact`, logs to `$FAKE_LOG`.
* `tests/fixtures/fake-claude.sh`.
* `tmuxArgs(…, socket)` (`tests/unit/items.mjs:239`) for a private tmux server.
* `restartServer` (`tests/browser/run.mjs:193`).
* `bin/homebase.mjs` exports `main`/`wait`/`api` taking `env`, so a scenario drives the CLI as an agent would.

**To add**
1. Fakes that write the transcript entries `turnState` reads (`user`+`turnPosition`, `assistant`, `system/turn_duration`) to `$HOME/.claude/projects/<slug>/<id>.jsonl`. The stream fake extends its script; a tmux fake does the same per typed line.
2. A test clock: one server `now()` honouring `HOMEBASE_CLOCK_OFFSET_FILE` (test env only, like `HOMEBASE_CODE_DIR`), plus `HOMEBASE_REAP_MS` for the reaper and idle tick.
3. `tests/scenarios/run.mjs [filter]` + one file per scenario. Each step is an action plus the expected `chatState` from `/api/sessions` and `/api/helpers/<id>`. On failure it prints the timeline of states seen. Separate from `test.mjs` (slow, tmux-bound); later gated in `npm run ship`.

**First 5 scenarios**
1. *Reload mid-turn:* a stream helper in `sleep`; restart → `working` again within 5 s, `RESUMED` in the fake log, never `stopped` meanwhile. It finishes → `done` once; the parent's `wait` (and later the phase-5 note) fires once.
2. *Idle-close the parent:* helper working; advance 16 min → parent idle-closed, helper untouched. Helper finishes → not reaped; the parent's next write resumes it and the finish note is there.
3. *Ask then reload:* helper `question` → `s.waits` with options. Restart → no waits row with dead buttons, the marker is ignored; a send resumes it and the answer reaches the fake.
4. *Close / reopen:* helper commits; stop → `kept`. Opening its chat starts no process; a send re-opens it with the worktree present. Advance 31 min while viewed → kept; unviewed → reaped "idle for 30 min".
5. *Start on issue, view stays:* chat A open; Start on `#N` → the open chat and saved binding are still A, a background row appears, and the card reads starting then in progress only once that row works. Chat B naming `#N` changes nothing. Also: a poll with A missing leaves the pane on A.

Next: `/clear` in a parent with running helpers, a Mac sleep gap (`wakeClock`), API error then autoretry, Dismiss while a helper waits.

## Appendix A: rules the server depends on

| # | Rule | Read at | Breaks when skipped | Verdict |
|---|---|---|---|---|
| R1 | `**▸ Topic**` | `summaries.mjs:8`, `log.mjs:54-142` | Header, milestones | Keep as rule |
| R2 | `· needs you` | `summaries.mjs:9` → `sessions.mjs:550` → idle `keptOpen` `idle.mjs:64`, `helperView` `helpers.mjs:277`, reaper `:322`, push | Row group, idle-close, `wait` returns early | MCP `set_waiting` + Stop-hook lint; text fallback |
| R3 | `**TLDR:**` | `summaries.mjs:4,66` → helper outcome, `bin/homebase.mjs:100` | Useless `wait` output | Stop-hook lint |
| R4 | `**Waiting on you:**` + options | `asks.mjs:34-98`, `sessions.mjs:563-567`, `items.mjs:339-346,519` | No chips; the MR row isn't linked | MCP `set_waiting` |
| R6 | AskUserQuestion | `hooks/asking.mjs`, `stream.mjs mark()` | n/a (structured) | Keep |
| R8 | `homebase status … --mr` | `server.mjs:324`, `reports.mjs`, `sessions.mjs:477` | MR row falls back to text | MCP `set_status`; `done` implied by merge/close |
| R9 | `helper start --wait` in background | `bin/homebase.mjs:189`, `helpers.mjs:126` | Foreground block, no wake | MCP `helper_start` |
| R10 | re-arm `wait`, re-arm after restart | `bin/homebase.mjs:120`, `readHelper` `reportRead` | Parent never hears the finish | Delete: server notice (phase 5) |
| R11 | `helper stop` | `helpers.mjs:185` | n/a (reaper) | Keep + MCP |
| R12 | don't relay a helper's question | `bin/homebase.mjs:98` | Duplicate Needs you | `helper_read` returns no question text |
| R13 | `HELPER_RULE` | `tmux.mjs:71` | As R2/R3 | Keep, shorter |

Pure prose (Replies style, Questions wording, Tests, Plans, Formatting, Search, the local hobby/work process rules) stays as rules.

## Appendix B: helper lifecycle today

| State | Decided by | Next |
|---|---|---|
| starting | registry entry without transcript, or no tmux within 15 s | working, exited |
| working | `turnState` (`turns.mjs:187`); stream `turns>0` overrides | waiting/idle, asking, stopped, compacting |
| asking | marker via `pendingAsk` | working; idle if the stream child is gone |
| needs you | reply text (R2) | working on the next prompt |
| waiting → idle | `status()` by age (`sessions.mjs:432`) | closed by the reaper (30 min, or report read) |
| stopped | stream helper without a child mid-turn; `apiError` | working on a send or autoretry |
| exited | tmux driver, tmux gone | closed at once |
| closed | `closedAt` | re-opened on send or opening it (`server.mjs:567,776`) |

Main chat: live → idle-closed after 15 min unless `keptOpen` (`idle.mjs:56-92`) or Dismiss. It resumes on GET transcript (`server.mjs:780`) or a send (`control.mjs:132`). `/clear` hands off to a successor in the same tmux (`tmux.mjs:124-137`). A reload leaves tmux chats running; stream helpers are interrupted and resumed (`stream.mjs` `shutdown`/`resumeOpen`, `server.mjs:850`).

## Key Decisions

* One owner per state: `server/liveness.mjs` (`processOf`, `chatState`, quiet time). Today's bugs were readers disagreeing, not agents misbehaving, so this comes before any new agent protocol.
* Delete the "parent gone" reap rule instead of teaching it more cases: a parent is always resumable from its transcript, so its liveness never decides a helper's fate.
* Only a user gesture selects a chat, through one `select()` guarded by an allowlist test; polls, actions and server answers only update rows. Row buttons (Continue, Fix) stop opening the chat.
* `pickChat` may show a fallback but never persists it.
* Reads never start processes: re-open moves from `GET /api/transcript` to write paths (`ensureOpen`).
* Helper completion is pushed by the server into the parent chat, not left to the agent re-arming `wait`; this survives reloads, `/clear` and idle-close.
* Placement from structured facts only (Start-issue record, worktree, reports, MCP `set_waiting`); text parsing is kept as a fallback for chats started without the MCP.
* Harness first; every later phase is judged by scenarios.

Considered but skipped:
* More guards per symptom (status allowlists, per-caller `bindChat` removals): that is how today's 13 commits happened.
* An MCP `wait_helper`: a tool call can't block for an hour or wake an idle Claude.
* The MCP SDK: breaks no-dependencies; the JSON-RPC subset needed is tiny.
* Moving main chats to the stream driver for exact state: large, loses the tmux step-in; revisit after phase 3.
* Hiding "closed" helpers entirely: the closed state still frees worktrees and processes; only its user-facing friction goes.
* Making 9e36912 (row diffs starving the open chat) part of G4: it is fetch priority, not selection; its throttle stays.
* Running scenarios in `test.mjs`: slow and tmux-bound; separate runner, gated in ship later.

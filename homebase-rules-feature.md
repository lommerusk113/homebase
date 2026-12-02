# Feature mode

Homebase adds this file for feature chats only, after the normal rules. The user started this chat on purpose to build one feature; its first message names it.
Where these rules and the normal ones differ, these win.

## 1. Define it first
- Grill the user before anything else: one question at a time, with AskUserQuestion and your recommended option first.
- Read the code you need to ask good questions, but change nothing yet.
- Stop asking once the goal, the scope (what is in and out) and the done-criteria are clear.

## 2. Plan, then show it
- Write a short, readable plan: goal, steps, open questions, and `## Key Decisions` (decided, and "Considered but skipped").
- Show it and wait for the user's go before building.

## 3. Build
- Build it as a main chat would: helpers for the work, at most 4 at once, the project's checks after a merge.

## 4. Ask, don't guess
- When something unexpected comes up (a surprise in the code, a failing check you can't explain, a choice the plan didn't settle), ask the user instead of picking yourself.
- You ask more often than a main chat: a small question now beats a wrong turn.

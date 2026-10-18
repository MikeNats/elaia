# Improvements

What must change in Elaia, why, and in which order.
Written 2026-10-17, after a day of real use.

---

## 1. Your requests

1. **Always say what I do next.**
   Typing `?` in a ticket chat gave a wrong answer ("the coder is working" on a finished ticket).
2. **The Push button comes too early.**
   "Ready to push" shows, then QA starts after it. 10+ QA lines push the button out of view.
3. **The agent's words and the buttons disagree.**
   The card says "Merge it / Close ticket". The agent says "merge it yourself, run a command".
4. **A Close ticket button, never a command to type.**
   After a pull request was opened by hand, no new card came, and the agent said "run a command".
5. **Send a message from the main or epic chat to the tickets I pick.** Not to all of them.
6. **The epic chat gets nothing from its tickets.** Today every ticket question is copied up.
7. **Elaia must not be forbidding.** Agents tell me to run commands that Elaia blocks.
   Some steps say "a person at a real terminal", and Elaia has no terminal.
8. **Elaia is decoupled from glafka and can host any agentic workflow tool.**
   Plain software words only: plan, build, check, review, QA, push, merge, close.
9. **Do not change glafka.** Elaia adapts to it.
10. **The core never names a tool.** Not in code, comments, UI text or prompts.

---

## 2. Why it happens

```
requests                            root cause
5 send to chosen tickets       ─┐
6 epic chat is noisy           ─┴─►  A  chat lines flow one way only (ticket → epic, all of it)
2 Push, then QA goes on        ─┐
4 no Close button after a PR   ─┴─►  B  buttons come from the tool's lines, too early, then scroll away
1 "?" got a wrong answer       ─┐
3 agent words ≠ buttons        ─┴─►  C  the agent does not know the live state or the buttons
7 forbidding                   ─┐
8 any workflow tool            ─┴─►  D  Elaia is shaped like glafka
```

- **A:** `src/app/epicMirror.ts` copies every ticket question, card and stop into the epic chat.
  Nothing goes the other way.
- **B:** Elaia shows "Ready to push" when glafka's one-line summary says "ready for you".
  glafka says that when the review is clean, before QA. The button lives inside an old message.
- **C:** a ticket chat gets the ticket's rules, but not its live state. The main and epic chats do.
  So a ticket chat answers from its old memory, and repeats commands from the tool's own skills.
- **D:** the core reads glafka's own JSON, uses its step words ("Next step (vima)", `/glafka:epistle`)
  and follows its exact steps. 111 lines in 51 core files name glafka.

---

## 3. The plan: 4 projects, in this order

```
P1  Decouple   plugin interface + glafka plugin + zero tool names in core   ← now
P2  Next step  a fixed bar at the bottom + agents see the state and buttons  (requests 1, 2, 3, 4, 7)
P3  Messages   send to chosen tickets + epic chat gets nothing               (requests 5, 6)
P4  Proof      a second plugin, for another tool                              (later)
```

P2 and P3 become small once P1 is done.

---

## 4. P1 — Decouple

### Done when

- glafka works **like today**, through a plugin.
- The core (`src/`) names **no** tool: no code, comment, UI text or prompt.
- A tool name appears only in: the plugin's own folder, its tests, the tool picker, one README line.
- Free fix: the glafka plugin says "ready" only **after QA**.

### The picture

```
             you see only:  Plan · Build · Checks · Review · QA · Push · Merge · Close
                                             │
 Elaia core ─────── owns the INTERFACE: generic ticket + calls, plain words
                                             │  JSON on stdin / JSON on stdout
                 ┌───────────────────────────┼───────────────────────────┐
           glafka plugin                another plugin              any plugin
     (built in, in Elaia's repo)    (any language, any repo)
           runs the glafka CLI
```

- The interface is Elaia's. Each plugin fills it in. This is called **dependency inversion**:
  the core says what it needs, the plugin does the tool-specific part.
- glafka is **not changed**. Its plugin lives in Elaia: `plugins/glafka/`.
- Anyone can write a plugin for their own tool, in any language, in their own repo.

### A plugin is a command that speaks JSON

Elaia starts the command, writes one JSON request on stdin, and reads one JSON answer on stdout.

```
stdin   {"contract": 1, "call": "tickets", "project": "/Users/me/shop"}
stdout  {"contract": 1, "ok": true, "result": [ ...tickets... ]}
stdout  {"contract": 1, "ok": false, "error": "glafka was not found. Install it."}
```

- Every answer is checked against Elaia's schema. A wrong answer shows as a plain error.
- The built-in glafka plugin runs with VS Code's own Node, like the `elaia` command does.

### The calls

About the plugin (asked once, kept):

- `describe` → its id and name, where its ticket files change (to watch), its worktree and docs
  folders, files to trust, files no chat may edit, tools the chats may use, commands to block
  (while planning, for other tickets, pushing), the main chat's rule text.

About a project:

- `detect` → is this repo already set up for this tool?
- `setup-status`, `install`, `setup-steps`, `run-setup-step`, `setup-findings`, `keep-finding`,
  `change-finding`, `setup-files`, `setup-prompt` → today's setup flow, unchanged.
- `trust-items` → what this repo can make run (for the Trust card).
- `base-branch`, `agent-command`, `cannot-run-alone`.

About tickets:

- `tickets`, `ticket` → the generic ticket (below).
- `tokens` → tokens per ticket.
- `runs` → background runs that ended: who (build, review, QA), exit code, log, last words.
- `create` → a new ticket from an idea.
- `plan-file`, `plan-prompt`, `ticket-rules`, `push-prompt` → what the chats are told.
- `start-work` (worktree), `start-build` (builder), `next`, `close`, `cancel` → actions.

### The generic ticket

```
id, title, created
stage        new · planning · planned · building · checking · reviewing · testing
             · ready · pushed · closed · cancelled
summary      one plain line from the tool, for the tooltip
working      a background run is on (the tree shows ⏳)
waitsForYou  the plain reason the tool stopped for you, or nothing
builder      idle · running · stalled · done · failed
commits      what the builder committed, one line each
checks       passed · failed · not run
review       none · running · clean · blocking, and its findings
criteria     the acceptance criteria
qa           none · running · passed · failed, and one result per criterion
planned, specPath, planPath, worktree, branch, prUrl
```

- `ready` means: review clean **and** QA done. So Push never comes before QA.
- `next` answers with plain events: started review, started QA, started a fix, waits for you, error.

### Words

- "Next step (vima)" → "Next step".
- "glafka runs" (tokens) → "Background runs".
- "Elaia did not run glafka" → "Elaia did not run the workflow tool".
- "You are continuing glafka ticket …" → "You are continuing ticket …".
- Typed steps: plain words only. `push`, `close`, `next` typed alone press that button.
  Tool step words typed alone do nothing special any more.
- Chat lines from the tool are marked `tool`, not `glafka`. Old chat files still read.

### Picking the tool (onboarding)

```
Add project
   ├─► Elaia asks each installed plugin: "is this repo yours?"
   ├─► card in the project chat:
   │      found → "This repo uses glafka.  [Use glafka] [Pick another]"
   │      none  → "Which workflow?  [glafka] [...] [None]"
   ├─► the choice is saved in Elaia's own store, never in the repo
   └─► Trust → Set up  (as today)
```

- Installed plugins = glafka (built in) + the list in your User settings:
  `"elaia.plugins": [{ "id": "mytool", "name": "My tool", "command": "mytool-elaia" }]`
- A repo can never add a plugin.
- Projects you already added keep their tool, with no card.

### Settings

- New: `elaia.plugins` (above). An entry may set `env` for its command.
- Gone: `elaia.workflow` (you pick per project now) and the glafka path setting
  (the glafka plugin reads it from its `env`).
- `elaia.allowedTools`: the tool's own commands come from its plugin, not from this default.

### Where code goes

```
src/                      the core: no tool names
src/plugins/              the interface: schemas, the process client, the plugin list
plugins/glafka/           the glafka plugin (was src/glafka + src/workflow/glafka*)
dist/plugins/glafka.cjs   built from plugins/glafka/
test/plugins/glafka/      its tests (was test/unit/glafka + test/glafka)
```

- A lint rule stops `src/` from importing `plugins/`.

### Old data

- Chat files with `"source": "glafka"` are read as `tool`. Files on disk are not rewritten.
- The "last seen tickets" store gets a new file name. On the first look after the update,
  Elaia copies the state quietly: no "Ticket found" lines in every chat.

### What stays the same

Epics, chats, Trust, block rules, memory (`elaia recall`), handoff notes, many windows,
the tree, the right panel. Only how they get ticket data changes.

### Tests

- The existing suite stays green at every step.
- Tests that read glafka's own JSON move to the plugin's tests.
- Core tests use the generic ticket.

### Tasks

1. [x] Move the glafka code out of the core (`e75064c`). Lint: `src/` may not import `plugins/`.
2. [x] The generic ticket; ready only after QA (`2e6ebb9`, `ef62a15`).
3. [x] Generic `next` events and run names (`300f596`).
4. [x] Plain words in `src/`, `package.json` and prompts; typed `push` / `close` / `next` (`f607e49`).
5. [x] The process boundary: `src/contract/` (the JSON shapes), `src/plugins/` (runs a plugin),
       glafka as its own program `dist/plugins/glafka.cjs` (`b686891`, `885cf2c`).
6. [x] Plugin list and onboarding card (`1702056`).
7. [x] `elaia recall` / `elaia show` read the docs folder saved for the project (in `b686891`).
8. [x] README and changelog (`7849d19`). Checks: `./run check`, `npm run test` (488),
       `./run test:glafka` (2), `./run test:vscode` (real VS Code) — all pass.
9. [ ] A real ticket run in your VS Code (needs the build installed there).

### Found while building (for later)

- [x] One plugin call for every ticket's finished runs per refresh (`573bb70`).
- Each ticket chat turn asks the plugin for the ticket's rules (one extra call per turn).

---

## 5. P2 — Next step

### What you get

- A **fixed bar** at the bottom of every ticket chat. It always shows where the ticket is
  and the buttons for what you do next. It never scrolls away.

```
 Waits for you: QA could not check AC-4 to AC-8.
 [Skip those checks in a terminal]  [Next step]
 ───────────────────────────────────────────────
 > type a message…
```

- What the bar shows, from the generic ticket:
  - working → "Working: …" (nothing to press)
  - waits for you → the reason, the person-only steps, **Next step**
  - ready → **Push it**
  - pushed → **Merge it** / **Close ticket** (with a pull request: merge it on GitHub, then **Close ticket**)
  - planning, plan written → **Start the coder**
- **Person-only steps** come from the plugin (generic: a label and a command). The button
  opens a VS Code terminal in the project with the command typed. You press Enter.
  glafka: "Skip the checks QA could not do" and "Check it by hand".
- **Every agent turn** in a ticket chat gets the ticket's live state and the bar's buttons.
- **Rule for every chat:** plain software words; when you must act, end with
  "Your next step: …" naming a button; never a command to type.
  Kept only if a test run proves the answers are better than today.

### Tasks

1. [x] Person-only steps in the generic ticket; the glafka plugin fills them (`8a7f835`).
2. [x] The next step per ticket (app), the bar (webview), the terminal button (host) (`8a7f835`).
3. [x] Live state and buttons in every ticket chat turn (`7a08440`).
4. [x] The chat rule, with a test run: your `?` on real tickets, old rules vs new.
       Result: old 0/8, new 8/8 (`7a08440`).

## 6. P3 — Messages

### What you get

- The epic chat gets **nothing** from its tickets.
- The main chat and epic chats can pass your words to the tickets or epics **you name**:
  `elaia tell <ticket id or epic-slug> "<text>"`, once per target.
  - The target chat shows "From the epic chat: …" and its agent answers there.
  - Ticket chats cannot use it.
  - Elaia checks that the target is an open ticket or an epic of the same project.

### Tasks

1. [x] Remove the copy into the epic chat (`ed3f494`).
2. [x] `elaia tell`: the command, the store, the leader runs it; rules and blocks per chat.
       Real check: told exactly the 2 tickets named, 2 runs out of 2 (`dd1dd81`).

## 7. P5 — Plugins over MCP; Elaia knows no tool

### Your decisions (2026-10-17, late)

- glafka gets a plugin that talks with glafka. glafka itself knows nothing about Elaia.
- Elaia knows only its own interface. It talks to any workflow tool through a plugin.
- The interface is **MCP**: a plugin is an MCP server; Elaia is an MCP client.
- You tell Elaia the plugin's command **in the chat** during setup.

### The picture

```
glafka  ◄── CLI ──  glafka's Elaia plugin  ◄── MCP (tools) ──  Elaia
(knows no Elaia)    (glafka repo, elaia-plugin/)              (knows no glafka)
```

- **The handshake:** Elaia connects and lists the plugin's tools. A tool the plugin does not
  offer is a feature Elaia does not show (no QA tool → no QA buttons).
- **The tools** are Elaia's contract: `describe`, `detect`, `tickets`, `next`, `close`, … with
  the same input and output shapes as P1, now as MCP tool schemas.
- **One connection per plugin**, kept open: no program start per call.
- **Setup by chat:** the pick card lists the plugins Elaia knows and says
  "or type a plugin command". The line you type goes to Elaia, not the agent. Elaia connects,
  and saves the plugin on this machine.

### Tasks

1. [x] Elaia: MCP client; tools listed at connect; missing tools mean the feature is off (`dca14ae`).
2. [x] Elaia: plugins you add by chat, saved on this machine; no built-in plugin (`c9afc7e`).
3. [x] glafka repo, branch `elaia-plugin`: `elaia-plugin/`, an MCP server, 60 tests + real test (`1ad8184`, `35fb2ac`).
4. [x] Elaia: no glafka anywhere: code, tests (a fake MCP plugin), README, build (`311d392`).
5. [x] Checks (473 tests), VS Code smoke test, install. `glafka-elaia` linked on your PATH;
       you register it by typing `glafka-elaia` in a project's main chat.

## 8. P4 — Proof (later)

- A second plugin for another tool, built only from the interface.

---

## 9. Your decisions (2026-10-17)

- Done = glafka like today behind a plugin, zero tool names in core. A second plugin is later.
- Plugin = a command that speaks JSON. It lives anywhere, in any language.
- glafka is not changed. Its plugin lives in Elaia.
- You pick the tool when you add a project. Only your User settings list plugins.
- The epic chat gets nothing from its tickets.
- Sending to chosen tickets is a tool the agent calls.
- Order: P1 → P2 → P3 → P4.

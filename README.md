# Elaia

**Every ticket a worktree. Every worktree an agent. Every project at once.**

Elaia is a multi-agent orchestrator for VS Code. It runs any agentic workflow tool through a
plugin (see [Plugins](#plugins)).

- **A main agent per project.** Give it a spec: it plans an epic and splits it into tickets.
- **Every ticket gets its own git worktree** (its own folder and branch) **and its own agent**,
  which plans, codes, tests and reviews it.
- **All in parallel:** tickets run at the same time, in as many projects as you add.

The project is the tree, an epic is a branch, a ticket is a sprig, and the workflow tool is
the owl that watches each one. **Elaia** (ἐλαία) is Athena's olive tree; on the Athenian coin, the
owl (γλαύξ) stands beside an olive sprig.

**The sidebar** (VS Code's left side):

- **shop** ×
  - <img src="media/icon-main-chat.svg" width="16" alt="tree"> Project chat
  - • <img src="media/icon-epic.svg" width="16" alt="branch"> **Checkout v1** &nbsp; 0/3 &nbsp; ← an epic
    - <img src="media/icon-ticket.svg" width="16" alt="sprig"> Total with VAT
    - ⏳ CSV export
- - Add project

**The Elaia tab** (a ticket open):

```
┌────────────────────────┬────────────┐
│ shop › Total with VAT  │ TICKET     │
│ Plan ready.            │ stage      │
│   [Approve] [Change]   │ QA per AC  │
│ QA finished.           │ review     │
│ ▸ show details (42)    │ tokens     │
├────────────────────────┤ [diff]     │
│ > type a message…      │ [folder]   │
└────────────────────────┴────────────┘
```

## What you get

- **Every project in one place.** Add a repo, pick its workflow tool, and Elaia sets it up,
  step by step.
- **A main chat per project.** Give it work, and it decides first: one ticket, or more?
  One ticket: its own chat plans it with you (questions, spec, plan) and stops at the
  plan. More: it writes an epic. You can also set the project up there.
- **Epics.** Each epic has its own chat: it cuts the work into tickets, and you approve there.
  Elaia makes the tickets, and the epic chat writes each spec and plan. A ticket's questions
  stay in the ticket's own chat.
- **Tell the tickets you name.** Ask the main chat or an epic chat to pass something on, and
  it sends it to just those tickets or epics (`elaia tell`). Their own chats answer.
- **Build.** A written plan gets a card with **Build**. Elaia makes the ticket's
  worktree; then the ticket's own chat runs the build and waits for it: the coder, the review
  and the test. An epic you approved as a whole builds its tickets without the card.
- **One chat per ticket.** It keeps to its own ticket and worktree. Type `push` or `close`
  alone and that button is pressed for this ticket.
- **Close cleans up.** **Close ticket** is the OK, with no extra question. Once the tool has
  closed the ticket, Elaia writes its chat into the repo's `.elaia/chats/`. Only if that worked,
  it removes its own copies for that ticket on this machine: the notebook, run logs, photos,
  the session, your picks, the Inspect record. It keeps the repo copy, the handoff notes and the
  usage record, and never touches the tool's own files. Close waits while the chat answers, in
  any VS Code window. Cancel, a close done outside Elaia, and a Close pressed in a window that
  does not keep the chats remove nothing.
  When the tool learned rules in the ticket, one card lists them first: **Keep** or **Drop**
  each one, or all at once. Only your press keeps a rule; typed words press it only when they
  are the button's name.
- **A quiet chat:** the agent, each run's own report, and the buttons. Nothing else.
  The ticket's state (stage, checks, review findings, QA per criterion) is in the right
  panel, under the tool's own **Steps** ("Plan ✓ ─ Build ✓ ─ Review ●"); its **Activity**
  keeps each run's report.
- **A card when the ticket needs you.** When only you can go on, the ticket's chat shows a
  card: **Done** after the review and QA (**Open the app**, **Create the PR**), then **Merge it**
  and **Close ticket**, or **Build again** (with the tool's reason) when a build ended before
  ready. A ticket with a pull request open never offers **Create the PR**. When the tool stops
  and must ask (say, which plan to use), the card is **the tool's own question, with its
  own answers**. Once you answer it, it is not asked again until the tool moves on. If your
  answer fails, the question comes back. If you answer and nothing new happens, the card is
  **Build again**. Every button is in the chat, under the newest message; the right panel has none.
- **One notebook per ticket.** Elaia keeps each ticket's story in one file in its own storage:
  where the tool has the ticket, your presses, and the cards it showed. The ticket's one card
  comes from it, so it is right again after a VS Code restart.
- **When the tool stops for you.** The Build turn waits for the tool's result, so the chat's
  answer says what you must do, in plain words. The **Build again** card shows the tool's reason.
- **Plain answers.** Ask `?` and the agent knows the ticket's real state. What you can do next
  is a button under its answer, never a button name in its text.
- **Few permission cards.** If the agent was refused a tool but found another way, you
  get no card (the refusal is in the details). A card shows only when it is stuck.
- **Dots** on the tree for anything you have not seen yet.
- **Tokens:** the tool's background runs and the chat, with cache read and cache write.
- **Usage:** your plan's real limits (session, week, and when each resets), as the agent
  reports them after each chat reply and each background run. Claude reports them (2.1.300 or
  newer); another agent shows none until Elaia can read its output. Hover for what Elaia spent.
- **Memory.** Every chat is kept in the repo's `.elaia/` folder, which git ignores.
  Every agent can search it with `elaia recall`.
- **Handoff.** When a chat's agent is 70% full, it writes a handoff note.
  Your next message goes to a fresh agent that gets the note.

## The tree and its icons

| Icon                                                       | Is                                                                                               | Click it                                             |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| <img src="media/icon-main-chat.svg" width="18" alt="tree"> | the **main chat** of a project (the Elaia tree)                                                  | plan epics, set the project up                       |
| <img src="media/icon-epic.svg" width="18" alt="branch">    | an **epic** (an olive branch); `done/total` on the right                                         | its own chat: approve, ask, coordinate               |
| <img src="media/icon-ticket.svg" width="18" alt="sprig">   | a **ticket**, idle (an olive sprig) — ready for you, needs you, or not started; hover says which | the ticket's chat                                    |
| ⏳                                                         | a ticket, **working** (the klepsydra, a water clock)                                             | the ticket's chat                                    |
| ✔                                                          | a ticket, **closed**                                                                             |                                                      |
| small blue dot                                             | something here **you have not seen**                                                             | goes once you open the chat and scroll to its bottom |

The family: the tree is the project, a branch is an epic, a sprig is one ticket.

**The left bar:** the olive tree icon opens Elaia. Its sidebar (the tree) is open while
the Elaia tab is the one you are on, so the icon looks selected exactly then. Switch to
another tab and the sidebar closes; come back and it opens again.

## What is kept, and where

```
<repo>/.elaia/chats/project.jsonl             the main chat      ┐ on this machine only:
<repo>/.elaia/chats/epic-<slug>.jsonl         an epic's chat     │ git ignores .elaia/
<repo>/.elaia/chats/<ticket-id>.jsonl         a ticket's chat    │ (it has its own .gitignore)
<repo>/.elaia/handoffs/<chat>/*.md            handoff notes      ┘
<repo>/docs/elaia/epics/<slug>/epic.json      an epic            ┐ on this machine only:
<repo>/docs/elaia/inbox/                      files you dropped  ┘ git ignores docs/elaia/
```

- Chats are written as they happen, one JSON line per message. Only what was **shown**
  is kept; tool output stays in VS Code's storage.
- Git never sees them: no noise, and a pasted secret never reaches the repo.
- Both folders hold their own `.gitignore`, so your repo's `.gitignore` is never touched.
- What is in git: only the tool's own spec, plan and decisions.
- The cost: chats and epics do not travel with the repo. A new clone or another machine
  starts empty.

## Searching it: `elaia recall`

Elaia puts an `elaia` command on every agent's `PATH` when it starts. Nothing to install.
You do not search yourself: ask any chat, and it answers with links.

```bash
elaia recall vat rounding         # this project
elaia recall vat rounding --all   # every project in Elaia
elaia show thread:epic-checkout-v1
elaia show docs/<tool>/tickets/<id>/spec.md --from 40
elaia tell 2026-10-17-csv-export "name the files <name>-<date>"   # main and epic chats only
```

It searches docs, epics, handoff notes and chats. `show` reads only the workflow tool's docs
folder, `docs/elaia/` and `.elaia/handoffs/` of projects added to Elaia.

## Install

1. Install Elaia:
   ```bash
   ./run install-ext
   ```
2. In VS Code: **Reload Window**, then click the olive tree icon in the left bar
   (or run **Elaia: Open Panel**). A new install shows "Elaia was updated" with a
   Reload button.
3. Add a project. Its first card asks which workflow you want:

```
[Use the default workflow] ──► installed when this machine does not have it
                               ──► Trust (if the repo can run things) ──► Set up runs on its own
[I have my own]            ──► type your plugin's command or path, and press Send
```

The default workflow is the `elaia.defaultWorkflow` setting: a plugin command, and how to
install it. Change it in your User settings to make another tool the default.

## How it works

```
 you ──► Elaia ──► your agent CLI (claude -p …) ──► plans, codes, answers
            │
            └──► the project's plugin ──► the workflow tool (tickets, worktrees, runs)
                 one JSON request in, one JSON answer out
```

- Elaia **never handles your login.** It runs the agent CLI you already have.
- Elaia's core knows no tool by name. It asks the project's plugin, in plain words:
  the tickets, the Build words, push, close.
- The main chat and epic chats may not start a worktree or a coder: only
  **Build** does. Epic and ticket chats may not make tickets, and a ticket chat
  may not run a step of any other ticket. The plugin says which commands those are.
- While a coder works, its ticket's chat only reads: no Auto mode, so a command outside
  your allow list (a `cat > file`, say) is refused.
- A ticket's chat starts in its worktree. It may still read the main checkout's docs
  folder of the tool (its spec and plan).

### One card at a time

A **card** is a message with buttons that asks you something (Trust, Set up, a plan to start).

```
chat ──► card on screen (always last, under the agent's text)
         │  you press one of its buttons
         ▼
         next card ──► ...
```

- Each chat shows **one card**. Any other card waits, unseen, until you press a button.
- You can **answer in words** instead of a button:
  - A button's own name ("keep", "build again", "create the PR") presses it. Case and signs do
    not matter.
  - A **Yes** or **No** button also takes `y` or `n`, in any case.
  - `push` or `close` typed alone runs that step.
  - Any other words go to the chat as a normal message, and the card stays. "yes" or "ok"
    press nothing: a bare "ok" never starts a build or a push.
  - While a project waits for its workflow tool, your line is the plugin command: no agent
    reads it.
- The agent's own question: your message answers it.
- A card that no longer fits closes, never shown. Example: Trust and Set up wait until the
  project has its workflow tool.
- Cards stay short: Set up lists only what is missing; Trust folds its list of commands.

## Plugins

Elaia knows no workflow tool by name. A **plugin** connects one tool to Elaia, and the tool
itself does not need to know Elaia: the plugin does the work.

```
workflow tool  ◄──  its plugin  ◄── MCP ──  Elaia
```

- A plugin is an **MCP server** (stdio), in any language. Each of Elaia's calls is one of its
  tools: Elaia calls it with `{ "project": "…", "args": { … } }` and reads `{ "result": … }`
  from its structured content.
- **The handshake:** Elaia lists the plugin's tools once. Only `describe` is required. A tool
  it does not offer turns that feature off, with no error and no message (no `answer` tool:
  no answers to a question).
- **The tools:** `describe` (first: the tool's name, folders, rules and chat texts), `detect`,
  `tickets`, `ticket`, `tokens`, `runs`, `create`, `start-work`, `close`, `rules-to-keep`, `cancel`,
  `base-branch`, `agent-command`, `cannot-run-alone`, `setup-next`, `setup-answer`,
  `plan-prompt`, `ticket-rules`, `push-prompt`, `build-prompt`, `trust-items`, `answer`.
- **Setup is led by the plugin:** Elaia asks `setup-next`, shows the plugin's card (or runs its
  agent prompt in the main chat), and sends the button you pressed to `setup-answer`.
- **Build one:** [docs/build-a-plugin.md](docs/build-a-plugin.md) says every tool, shape and rule.
- The shape of every answer: `src/server/services/tools/calls/` (zod schemas). A ticket's `stage` is one of: new,
  planning, planned, building, checking, reviewing, testing, ready, pushed, closed, cancelled.
  **ready** means review clean and QA done.
- One connection per plugin stays open while Elaia runs.

**Giving Elaia a plugin:** add a project. Its main chat asks which workflow tool to use. Type
the plugin's command there (`mytool-elaia`, say) and press Send. Elaia connects, saves the
plugin on this machine, and offers it as a button next time. The line goes to Elaia, not to
the agent. A repo can never add a plugin. Your User settings can also list plugins:

```json
"elaia.plugins": [{ "id": "mytool", "command": "mytool-elaia", "args": [], "env": {} }]
```

## Settings

| Setting                 | Default                         | What                                                                                                                               |
| ----------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `elaia.defaultWorkflow` | a plugin and its install        | what **Use the default workflow** uses: `plugin` (its command) and `install` (run in Elaia's own tools folder when it is missing)  |
| `elaia.plugins`         | empty                           | workflow tool plugins you add (see [Plugins](#plugins))                                                                            |
| `elaia.platform`        | `claude`                        | the agent platform the workflow tool sets up                                                                                       |
| `elaia.agent`           | `claude`                        | `claude`, or `command` for any other CLI                                                                                           |
| `elaia.claudePath`      | `claude`                        | the Claude Code command                                                                                                            |
| `elaia.agentCommand`    | empty                           | for `command`: a CLI that reads the prompt on stdin. Empty = the workflow tool's default agent                                     |
| `elaia.permissionMode`  | `acceptEdits`                   | Claude permission mode for chat                                                                                                    |
| `elaia.allowedTools`    | skills, git read, ls/tree/mkdir | tools the chat may use without asking (the tool's own commands come from its plugin)                                               |
| `elaia.permissions`     | `auto`                          | `ask`: a card for each command outside your allow list. `auto`: agents run commands without asking; Elaia's block rules still hold |
| `elaia.handoffAt`       | `70`                            | % full at which a chat's agent hands over to a fresh one. `0` = never                                                              |

Only your User settings can set these, except `platform` and `handoffAt`. A repo's `.vscode/settings.json` cannot change what Elaia runs.

## Limits today

- **Only Claude** gets resumable sessions, hidden tool calls and handoffs.
  Other CLIs (cursor, gemini, kimi, opencode, copilot) run through `command`:
  the thread is sent again each turn, and their output shows as plain text.
- **Publishing:** Anthropic's docs do not cover a shipped extension that runs
  the user's own `claude` login. Ask Anthropic before you publish.

## Develop

```bash
./run check        # format + lint + typecheck
./run test         # unit + webview tests
./run test:vscode  # a throwaway VS Code: open the panel, add a project
./run test:e2e     # the whole flow, for real (see below)
./run package      # dist/elaia.vsix
```

`./run test:e2e` runs what a person does, with no VS Code:

```
tiny repo ─► default workflow ─► setup ─► a feature ─► ticket ─► plan ─► coder ─► review ─► QA ─► Done card
```

- Real workflow tool, real plugin, real agent. It **costs tokens** and takes 30–60 minutes.
- It presses cards like a person, types one button's name, and types a bare "ok" that must start nothing.
- It fails on: 2 minutes of silence, a panel error, a card it cannot press, no Done card.
- It never creates the PR. The log is `run.log` in its folder.
- `ELAIA_E2E_DIR=<folder> ./run test:e2e` keeps the files there; a second run goes on.

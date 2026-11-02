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

- **Every project in one place.** Add a repo, and Elaia finds its workflow tool. A repo that is
  not set up yet: tell its main chat "set up this project".
- **One Elaia at a time.** The first VS Code window that opens Elaia keeps it. Another window
  shows one line, "Elaia is open in another window.", and runs nothing. Once the first window
  closes, or crashes, the next one starts Elaia by itself, with no reload.
- **A main chat per project.** Give it work, and it decides first: one ticket, or more?
  One ticket: its own chat plans it with you (questions, spec, plan) and stops at the
  plan. More: it writes an epic. You can also set the project up there.
- **Epics.** Each epic has its own chat: it cuts the work into tickets, and you approve there.
  Elaia makes the tickets, and the epic chat writes each spec and plan. A ticket's questions
  stay in the ticket's own chat.
- **Build.** A written plan shows **Build** in the right column. Elaia makes the ticket's
  worktree; then the ticket's own chat starts the build. The coder, the review and the test run
  outside the chat, so you can go on talking there. While the coder works, the chat only reads.
  An epic you approved as a whole builds each written plan by itself, once.
- **One chat per ticket.** It keeps to its own ticket and worktree. Type `push` or `close`
  alone and that step runs for this ticket. Any other words go to the chat.
- **Close cleans up.** **Close ticket** is the OK, with no extra question. Once the tool has
  closed the ticket, Elaia writes its chat into the repo's `.elaia/chats/`. Only if that worked,
  it removes its own copies for that ticket on this machine: the notebook, run marks, photos,
  the session, your picks. It keeps the repo copy and the
  usage record, and never touches the tool's own files. Close waits while the chat answers and
  while the coder works. Cancel and a close done outside Elaia remove nothing.
- **A quiet chat:** you, the agent, and small tool lines ("Build done"). A button is not a chat
  line. The ticket's state (stage, checks, review findings) is in the right panel, under the
  tool's own **Steps** ("Plan ✓ ─ Build ✓ ─ Review ●"); its **Activity** keeps each run's report.
- **Buttons in the right column.** The top of the right column shows what you can do now, and
  it never folds. No button shows while the chat answers or a coder works. See
  [The buttons](#the-buttons).
- **A notification when a ticket is ready.** VS Code tells you once, when its stage becomes
  ready. It starts no agent and adds no chat line.
- **One notebook per ticket.** Elaia keeps each ticket's story in one file in its own storage:
  where the tool has the ticket and its pull request. The buttons come from it, so they are right
  again after a VS Code restart.
- **When the tool stops for you.** The ticket's chat wakes up and says why, and what you must do,
  in plain words.
- **Plain answers.** Ask `?` and the agent knows the ticket's real state and which buttons your
  screen shows.
- **No permission asks.** The agent runs commands without asking. Risky ones (`rm -r`, `sudo`,
  `curl`, `wget`, `npm publish`) are blocked. A refused command is the agent saying so in its own
  words. This is not a sandbox: a command written another way can still run.
- **Dots** on the tree for anything you have not seen yet.
- **Tokens:** the tool's background runs and the chat, with cache read and cache write.
- **Usage:** your plan's real limits (session, week, and when each resets), as the agent
  reports them after each chat reply and each background run (Claude 2.1.300 or newer). No model
  starts only to ask for them. Hover for what Elaia spent.
- **Memory.** Every chat is kept in the repo's `.elaia/` folder, which git ignores.
  Every agent can search it with `elaia recall`.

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
<repo>/.elaia/chats/<ticket-id>.jsonl         a ticket's chat    ┘ (it has its own .gitignore)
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
```

It searches docs, epics and chats. `show` reads only the workflow tool's docs
folder and `docs/elaia/` of projects added to Elaia.

## Install

1. Install Elaia:
   ```bash
   ./run install-ext
   ```
2. In VS Code: **Reload Window**, then click the olive tree icon in the left bar
   (or run **Elaia: Open Panel**). A new install shows "Elaia was updated" with a
   Reload button.
3. Add a project. Elaia finds its workflow tool:

```
the tool saved for this project
  └─ none? the first plugin that says it is installed there   ──► saved for the project
       └─ none? a plugin that starts, but the repo is not set up ──► tell the main chat "set up this project"
            └─ none? no tool: the main chat says which settings to use, and how to install the default one
```

Plugins come from the list saved on this machine, `elaia.plugins`, and `elaia.defaultWorkflow`, in
that order. Elaia never runs an install command by itself, and never starts the setup by itself.

## How it works

```
 you ──► Elaia ──► one open claude per chat ──► plans, answers, starts the build
            │
            └──► the project's plugin ──► the workflow tool (tickets, worktrees, runs)
                 one JSON request in, one JSON answer out
```

- Elaia **never handles your login.** It runs the Claude Code you already have. Words you type
  while it works go straight into the running turn.
- Elaia's core knows no tool by name. It asks the project's plugin, in plain words:
  the tickets, the Build words, push, close.
- A coder runs in the background, through the tool. The chat and the coder share only files.
- While a coder works, its ticket's chat only reads: a command outside your allow list (a
  `cat > file`, say) is refused.
- A ticket's chat starts in its worktree. It may still read the main checkout's docs
  folder of the tool (its spec and plan).

### The buttons

A button shows when the ticket's or epic's state fits. It is not a chat line, so nothing has to
close it.

```
state of the ticket or epic ──► top of the right column
                                │  you press a button
                                ▼
                                your line in the chat, then the step runs
```

| When                                | The right column offers                     |
| ----------------------------------- | ------------------------------------------- |
| Ticket not started, plan written    | **Build**, Open the plan                    |
| Ticket ready, no pull request       | **Create the PR**, Open the app             |
| Pull request open, or ticket pushed | **Close ticket**, the pull request link     |
| Worktree folder gone                | **Close ticket**, **Cancel ticket**         |
| New epic, no tickets yet            | **Cut the tickets**                         |
| Epic with tickets, not approved     | **Approve whole epic**, **Approve tickets** |

- A ticket that ever had a pull request never offers **Create the PR**, even if the tool forgot
  the link.
- A ready ticket also shows how to test it, there and unfolded.
- An Approve button stands for the plan you saw. If the plan changed, it approves nothing and
  the new plan shows.
- To merge a pushed ticket with no pull request, say so in the chat.
- You can talk to the chat in words at any time. Only `push` or `close`, typed alone in a ticket's
  chat, runs a step. "yes" or "ok" never starts a build or a push.
- Old chats: an old card no longer shows, and it holds nothing. `elaia show` and `elaia recall`
  still read it.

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
  it does not offer turns that feature off, with no error and no message.
- **The tools:** `describe` (first: the tool's name, folders, rules and chat texts), `detect`,
  `tickets`, `ticket`, `tokens`, `runs`, `create`, `start-work`, `close`, `cancel`,
  `base-branch`, `cannot-run-alone`, `plan-prompt`, `ticket-rules`, `push-prompt`, `build-prompt`.
- **Setup is the chat's work:** the plugin's `chatRules` say what to do when you ask the main chat
  to set the project up. Elaia has no setup steps of its own.
- **Build one:** [docs/build-a-plugin.md](docs/build-a-plugin.md) says every tool, shape and rule.
- The shape of every answer: `src/server/services/workflow/pluginCalls.ts` (zod schemas). A ticket's `stage` is one of: new,
  planning, planned, building, checking, reviewing, testing, ready, pushed, closed, cancelled.
  **ready** means review clean and QA done.
- One connection per plugin stays open while Elaia runs.

**Giving Elaia a plugin:** list it in your User settings. A repo can never add a plugin.

```json
"elaia.plugins": [{ "id": "mytool", "command": "mytool-elaia", "args": [], "env": {} }]
```

## Settings

| Setting                 | Default                         | What                                                                                                |
| ----------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------- |
| `elaia.defaultWorkflow` | a plugin and its install        | the tool tried last: `plugin` (its command) and `install` (how you install it; Elaia only shows it) |
| `elaia.plugins`         | empty                           | workflow tool plugins you add (see [Plugins](#plugins))                                             |
| `elaia.claudePath`      | `claude`                        | the Claude Code command                                                                             |
| `elaia.allowedTools`    | skills, git read, ls/tree/mkdir | what a read-only chat may still run (the tool's own commands come from its plugin)                  |

Only your User settings can set these. A repo's `.vscode/settings.json` cannot change what Elaia runs.

## Limits today

- **The chat is Claude only.** Other agents come back through ACP. A coder is the tool's choice:
  it can be any agent.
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
tiny repo ─► "set up this project" ─► a feature ─► ticket ─► plan ─► coder ─► review ─► QA ─► Create the PR
```

- Real workflow tool, real plugin (on your `PATH`), real agent. It **costs tokens** and takes 30–60 minutes.
- It presses the right column's buttons like a person, and types a bare "ok" that must start nothing.
- It fails on: 2 minutes of silence, a panel error, a button it will not press, no Create the PR.
- It never creates the PR. The log is `run.log` in its folder.
- `ELAIA_E2E_DIR=<folder> ./run test:e2e` keeps the files there; a second run goes on.

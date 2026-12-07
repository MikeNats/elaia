# Build a plugin for Elaia

This page is for an agent (or a person) who wants a workflow tool to work inside Elaia.
Read it top to bottom once. Then use it as a reference while you build.

## 1. What a plugin is

Elaia knows no workflow tool. It only knows its own **plugin contract**.
A plugin sits between Elaia and one tool, and turns Elaia's questions into the tool's commands.

```
 Elaia  ──MCP over stdio──►  your plugin  ──its own commands / files──►  your tool
 (asks plain questions)      (translates)                                (does the work)
```

- A plugin is an **MCP server** that talks over **stdio**.
- Each Elaia question is **one MCP tool**: 17 of them. `describe` is in section 5, the other 16
  are in section 6.
- **Only `describe` is required.** Every other tool is optional. Leave one out, and Elaia uses
  its default (section 6) and goes on with **no error and no message**: that feature is just
  off. So start small, and add tools one by one.
- Elaia calls a tool with `{ project, args }`. You answer `{ result }`.
- Your tool does not need to know Elaia. Only the plugin does. **Never change your tool to fit
  Elaia**: the plugin adapts.
- Your tool's coder may run outside the chat, or in the ticket's chat (its skill starts it there,
  with an Agent tool call, say). Both work. Say which with `coder` in `describe` (section 5).
- The plugin can be written in any language that has an MCP server library.

The contract lives in this repo:

| File                                          | What it holds                                                                                                                                                      |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/server/services/workflow/pluginCalls.ts` | `CONTRACT = 4`, the 23 tool names, what `describe` must answer, the answer shape of every tool and which tools are long, ticket briefs and places, command results |
| `src/shared/ticket.ts`                        | the ticket shape, stages, finished runs                                                                                                                            |
| `src/shared/chat.ts`                          | `isSafeName` and the reserved names that `ticket.ts` checks                                                                                                        |

A TypeScript plugin can copy these 3 files into its own folder. They need only `zod`
(Elaia uses zod 4). Fix their imports after you copy them:

- `pluginCalls.ts` imports `@/shared`, Elaia's index file, which pulls in more files.
  Point it at your copies of `ticket.ts` and `chat.ts` instead.
- `ticket.ts` imports `./chat`, so keep `chat.ts` next to it.

Or write the shapes yourself from these files. Either way, Elaia checks every answer against
**its own** copy, so keep yours in step with it.

## 2. The smallest plugin

This plugin works. It has no tickets yet, so every Elaia feature is quiet.
It is TypeScript with `@modelcontextprotocol/sdk` (1.x) and `zod`.

```ts
#!/usr/bin/env node
import { existsSync } from 'node:fs';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const server = new McpServer({ name: 'my-tool-plugin', version: '1.0.0' });
const input = { project: z.string(), args: z.record(z.string(), z.unknown()).optional() };

// Every answer goes in structuredContent as { result }, and as JSON text too.
const answer = (result: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(result) }],
  structuredContent: { result },
});

server.registerTool('describe', { inputSchema: input }, async () =>
  answer({
    id: 'mytool',
    name: 'My tool',
    watch: null,
    docsDir: 'docs/mytool',
    allowedTools: [],
    chatRules: '',
    planFile: 'docs/mytool/{id}/plan.md',
  }),
);

// Without detect, Elaia thinks your tool is set up in no repo, and shows no tickets.
server.registerTool('detect', { inputSchema: input }, async ({ project }) =>
  answer({ installed: existsSync(path.join(project, '.mytool')) }),
);

server.registerTool(
  'tickets',
  { inputSchema: input },
  async ({ project }) => answer(readMyTickets(project)), // you write readMyTickets: it returns Ticket[]
);

void server.connect(new StdioServerTransport());
```

Add one `registerTool` per tool you support. A tool you leave out is a feature that is off.

### The same thing on the wire

If your language has no MCP library, this is what Elaia sends. On the wire, each message is
**one JSON object on one line**. They are shown on several lines here only to read them.

On one connection, in this order:

1. `initialize` (id 1). Answer it as any MCP server does.
2. `notifications/initialized` (no id, no answer).
3. `tools/list` (id 2). List all your tools in one answer: Elaia reads no second page.
4. `tools/call` for `describe`, with `project: ""`.
5. Then any `tools/call`, for as long as Elaia runs.

A call:

```json
{
  "jsonrpc": "2.0",
  "id": 7,
  "method": "tools/call",
  "params": {
    "name": "detect",
    "arguments": { "project": "/Users/me/code/shop", "args": {} }
  }
}
```

A good answer:

```json
{
  "jsonrpc": "2.0",
  "id": 7,
  "result": {
    "content": [{ "type": "text", "text": "{\"installed\":true}" }],
    "structuredContent": { "result": { "installed": true } }
  }
}
```

An error answer:

```json
{
  "jsonrpc": "2.0",
  "id": 8,
  "result": {
    "isError": true,
    "content": [{ "type": "text", "text": "There is no ticket called 2026-10-13-add-csv-export." }]
  }
}
```

Elaia's MCP client calls itself `elaia`, with version `4` (the contract number).

## 3. How Elaia runs your plugin

### Registering it

The person adds it once, on their machine, in VS Code **User** settings. Then every project can
use it:

```json
"elaia.plugins": [
  { "id": "mytool", "command": "my-tool-plugin", "args": [], "env": { "MYTOOL_BIN": "/opt/mytool/bin/mytool" } }
]
```

- Only the User value counts. A repo's own `.vscode/settings.json` cannot add a plugin.
- `id` and `command` must not be empty. A wrong entry makes Elaia say "Elaia settings are not
  valid", with the setting's name, until it is fixed.
- For an entry here, Elaia uses **this** `id`, not the `id` from `describe`.
- An older Elaia saved plugins typed in a chat, on this machine. That list is still read, first.
- An entry with the id of a saved plugin and a `command` replaces that plugin.
- An entry with the id of a saved plugin and no `command` only adds `env` to that plugin.
- An entry with no `command` and an id no plugin has is not used.
- `elaia.defaultWorkflow` names one more plugin, tried last. Its id is its command's file name.
- A plugin taken out of the settings, or given a new `env`, stops on the next full refresh
  (within a minute). A plugin is never stopped while its handshake still runs.

### Which plugin a project uses

1. The tool saved for the project. A saved tool that is gone is an error, never another tool.
2. None saved: the first plugin whose `detect` says `installed`. It is saved for the project.
3. None says so, but a plugin starts: it is on offer, not saved. The main chat says, in one line,
   to tell it "set up this project", and how to ask for a plugin for another tool. Your `chatRules`
   reach that chat, so they must say what to do.
   Once `detect` says `installed`, the plugin is saved.
4. No plugin starts: no tool. The main chat says, in one line, which settings to use and how to
   install the default one, then how to ask the chat for a plugin for your own tool:
   `build an Elaia plugin for <your tool>`. The chat still helps with the code.

Elaia never runs an install command, and never starts the setup by itself.

### The handshake

Elaia starts your plugin and keeps that one connection open. Over it, it sends `initialize`,
then `tools/list`, then `tools/call` for `describe` with `project: ""`.

- The whole handshake has **60 seconds**.
- It runs in the background. It never blocks VS Code.
- `tools/list` tells Elaia which tools you offer. You must offer `describe`.
- `describe` must not need a project. It gets `project: ""`.
- **Do not exit after the handshake.** Elaia sends all later calls over this same connection.
  The exit code does not matter.
- Elaia keeps the `describe` answer until the VS Code window reloads. After you change
  `describe`, reload the window.

When the handshake fails (no answer in time, no `describe`, a wrong shape, the process stopped):

- The error says why. It ends with the last 400 characters your plugin wrote to stderr.
- Elaia stops the process.
- Elaia's own retry waits 60 seconds.
- Every project that uses this plugin shows the problem. Until it works, no chat of that project
  starts an agent.

### While the tool is not ready

A project's tool is not ready while its handshake runs, after it failed, or when the saved tool
is not known on this machine. Then:

- The project shows why, for example "The workflow tool is starting." When the handshake ends,
  the project refreshes.
- The last tickets Elaia knew stay on screen, with **no buttons**.
- No ticket counts as closed.
- **No chat of that project starts an agent.** A turn first waits for the handshake. If the tool
  still has a problem, the chat says so and the turn does not run.

### The process

- **Working folder:** your plugin starts in the person's **home folder**, not in a repo.
  Use the `project` argument (an absolute path) for everything.
- **No shell.** The command runs as is. `~` and `$VAR` are **not** expanded. Use full paths.
- **The environment** is VS Code's, plus the `env` the person set for your plugin.
  `PATH` inside VS Code is often shorter than in a terminal (no version managers).
  Let the person tell you where your tool is with an env variable, and say so in your README.
- **stdout is only for MCP messages.** Print logs to stderr. Elaia shows stderr only when the
  handshake fails (the last 400 characters).
- **One process.** Only the one VS Code window that holds Elaia starts your plugin. Your own
  coder, or a person in a terminal, may still work on the same repo at the same time. Keep your
  files safe for that.
- **Restarts:** if your plugin stops, Elaia starts it again on the next call. It does not ask
  `describe` again.
- **Stopping:** Elaia closes stdin, then sends SIGTERM after 2 seconds, then SIGKILL after 2 more.
  This happens when VS Code closes, a window reloads, a handshake fails, or the plugin's command
  or env changes. So start long background runs (the coder, review, QA) **detached**, so they
  do not die with the plugin.
- **Time limits:** 150 seconds per call. These calls get 6 hours, because they can run checks,
  tests or a dev server: `start-work`, `close`, `cancel`.

## 4. Answers and errors

- **Input:** every tool gets `{ project: string, args: object }`. Section 6 lists each `args`.
- **Answer:** put it in `structuredContent` as `{ result: <answer> }`.
  (MCP needs `structuredContent` to be an object, so the answer is wrapped.)
  Without `structuredContent`, Elaia reads your text content as JSON and uses that as the answer.
- **Error:** return `isError: true` with a text content in plain words. Elaia shows those words
  to the person, so write them for a person: what went wrong, and what to do.
- **Bad arguments** (a missing id, an id you do not know, for a tool that acts on it) are errors
  too: answer `isError: true` with one sentence. Do not crash.
- **Shape check:** Elaia checks every answer with its own zod schema. A wrong shape is refused
  with the tool's name and the reason.
- **Command results:** tools that run something answer `{ code, stdout, stderr }`.
  `code: 0` means it worked. Any other code means it failed. What the person sees:
  - `start-work`, `close`, `cancel`: on failure, the first 8 lines of `stderr`
    (or of `stdout` when `stderr` is empty).
  - So put the reason first in `stderr`, in plain words.

## 5. `describe`: what the plugin says about itself

Called once, in the handshake. Paths are relative to a project.

| Field          | What Elaia does with it                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`           | Your plugin's short id: a safe name (letters, digits, `.`, `_`, `-`), and not `none` (kept for a project with no tool). Each project saves the id of its tool. Keep it the same across versions: a project whose saved id is gone has no tool.                                                                                                                                                          |
| `name`         | Shown to the person.                                                                                                                                                                                                                                                                                                                                                                                    |
| `watch`        | `{ dir, files }`: the folder where your tool writes when a ticket moves, and a regex (text, no flags) for the paths that count. Paths are **relative to `dir`**. The folder must exist; Elaia looks for it at start and once a minute. `null`: timer only (60 s).                                                                                                                                       |
| `docsDir`      | Where your tool keeps its docs (specs, plans). A ticket chat that works in its worktree also gets this folder of the main checkout (`--add-dir`). `elaia recall` searches it.                                                                                                                                                                                                                           |
| `allowedTools` | Claude permission rules for your tool's own commands that chats may run without asking, e.g. `Bash(mytool status:*)`.                                                                                                                                                                                                                                                                                   |
| `chatRules`    | Text added to every chat's system prompt: how the agent may use your tool, and what to do when the person says "set up this project".                                                                                                                                                                                                                                                                   |
| `planFile`     | Where the planning chat writes a ticket's plan, with `{id}`. Relative to the **main checkout**. Elaia does not tell the agent this path: your `plan-prompt` must. **Build** shows once `specPath` is set and this file exists and is not empty.                                                                                                                                                         |
| `coder`        | Optional. Where your coder runs: `outside` (the default) or `in-chat`. `outside`: **Build** starts it outside the chat, and the ticket's chat is read-only while it works. `in-chat`: the ticket's chat runs the coder itself, for a tool whose skills start their coder there. Elaia then never locks that chat and never gives it a fresh `claude` while the coder works, since either would stop it. |
| `stages`       | Optional. Your tool's own steps, in order, as `{ id, label, shows? }`, where `shows` is `commits`, `checks` or `review`, what that step lists when opened, with **plain labels** ("Plan", "Review"). Elaia draws them on the right panel and marks the ticket's `step`. None: no strip.                                                                                                                 |

**Optional steps:** a `stages` item may say `optional: true`. Elaia draws it only for a ticket at
that step, or one that lists it in `usedSteps`.

## 6. The tools

"Default" is what Elaia uses when you do not offer the tool. In the default, the feature is off,
and Elaia says nothing about it. "Refused" means Elaia answers it with a failed command result,
and nothing runs. Only a button the person pressed shows that refusal.

### Tickets

| Tool         | `args`          | Answer                    | When Elaia calls it                                                                                                                                                                                                                                                                    | Default                |
| ------------ | --------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `detect`     | —               | `{ installed }`           | Finding a project's tool (is your tool set up in this repo?), and **every refresh**. `false` hides the tickets, and the main chat says to set the project up.                                                                                                                          | `{ installed: false }` |
| `tickets`    | —               | `Ticket[]`                | Every refresh: the **open** tickets. A ticket that leaves this list counts as ended, unless `ticket` still returns it open. One bad ticket makes the whole answer fail.                                                                                                                | `[]`                   |
| `ticket`     | `{ id }`        | `Ticket \| null`          | One fresh ticket: when a ticket left `tickets`, to learn closed or cancelled, and for epics. Return the ended ticket with stage `closed` or `cancelled` (below).                                                                                                                       | `null`                 |
| `create`     | `{ idea }`      | `{ id }`                  | Making each ticket of an epic. `idea` is the ticket title. The id must follow the ticket id rules (section 7).                                                                                                                                                                         | refused                |
| `start-work` | `{ id }`        | command result            | **Build** button, step 1: make the worktree and register the plan.                                                                                                                                                                                                                     | refused                |
| `runs`       | `{ ids }`       | `{ [id]: FinishedRun[] }` | Every refresh: background runs that ended, per ticket.                                                                                                                                                                                                                                 | `{}`                   |
| `live-lines` | `{ id, since }` | `{ lines, next }`         | About every 5 s while a ticket works and the panel is open: what its coder said and did after place `since`, as short plain lines. `next` is the place to ask from next time. Elaia shows the lines in the right column. No model runs, so keep it cheap. Leave it out: no lines show. |
| `close`      | `{ id, keep? }` | command result            | **Close ticket**: the work is merged; remove the worktree. Refuse with words if it is not safe. `keep` (`all` or `none`) comes only when the ticket has `rulesToDecide`: the person pressed **Close, keep the rules** or **Close, drop the rules**.                                    | refused                |
| `cancel`     | `{ id }`        | command result            | Drop a ticket and its work.                                                                                                                                                                                                                                                            | refused                |
| `tokens`     | —               | `TokenRow[]`              | Every refresh, for the usage bar: tokens your background runs spent, per ticket.                                                                                                                                                                                                       | `[]`                   |

**`ticket` and ended tickets:** for a ticket that ended, return it with stage `closed` or
`cancelled`. `null` means "closed" for the ticket's chat, but an epic waits for ever on a
ticket it cannot see end. Return `null` only for an id you do not know.

### Chats

| Tool               | `args`                    | Answer         | When Elaia calls it                                                                                                                                                                                                                                                                          | Default  |
| ------------------ | ------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `plan-prompt`      | `{ ticket: TicketBrief }` | text           | A ticket's own chat starts: the prompt that plans it with the person (questions, spec, plan). Name the spec path and the plan path (`planFile`) here.                                                                                                                                        | `''`     |
| `ticket-rules`     | `{ place: TicketPlace }`  | text           | Every ticket-chat turn: which ticket and worktree this chat belongs to.                                                                                                                                                                                                                      | `''`     |
| `push-prompt`      | `{ id }`                  | text           | **Create the PR** button: the words the ticket's chat runs.                                                                                                                                                                                                                                  | `''`     |
| `build-prompt`     | `{ id }`                  | text           | **Build** button, step 2: the words the ticket's chat runs. With `coder: outside`, they must only start the build, outside the chat: coder, review and test go on by themselves. With `coder: in-chat`, the chat runs the coder in this turn. The person may type more words into this turn. | `''`     |
| `base-branch`      | —                         | text           | Diffs: the branch a ticket is compared with.                                                                                                                                                                                                                                                 | `'main'` |
| `cannot-run-alone` | —                         | text or `null` | Before **Build**, and on every refresh (for epics): why tickets cannot run on their own here yet, in words for the person. `null` = they can.                                                                                                                                                | `null`   |
| `chat-style`       | —                         | text           | When a chat starts: how this project's chats should write. It reaches new chats only.                                                                                                                                                                                                        | `''`     |
| `on-the-loop`      | —                         | true or false  | Each refresh: true means tickets and epics ask no questions and wait for no approval. A written plan builds by itself, and an epic's cut is approved by itself.                                                                                                                              | `false`  |

### Setup

Elaia has no setup steps. A project whose `detect` says `false` shows one line in its main chat:
tell this chat "set up this project". Elaia never starts that turn. Say in your `chatRules` what the
agent must do for that request:

- Run your tool's install command. The chat runs inside the lock, so leave your settings files out
  of `locked` until setup is done: setup writes them.
- Commit only what setup wrote, with a short message. Tickets only see committed files. Never commit
  a ticket's own spec or plan, or the person's other changes.

### Settings, rules and the lock

Every agent Elaia starts runs inside a lock (the macOS sandbox, or bubblewrap on Linux): it may
write anywhere except the
paths the lock keeps. A person changes settings and rules; an agent can only ask, and the person
decides on a card.

| Tool          | Args             | Answer         | When Elaia calls it                                                                                                            | Left out |
| ------------- | ---------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------- |
| `settings`    | —                | `Setting[]`    | Every refresh: each setting a person may change (`{ key, label, kind, options?, value }`), for the Settings page.              | `[]`     |
| `set-setting` | `{ key, value }` | command result | Only a person's click (the Settings page, or Change on a card). Check the value; refuse with words.                            | refused  |
| `locked`      | —                | `string[]`     | Every refresh: full paths no agent may write in this project (your settings and rules files). Elaia locks them for every chat. | `[]`     |
| `add-rule`    | `{ text }`       | command result | Only a person's click (Add rule on a card): one rule every agent in the project follows.                                       | refused  |

- `kind` is `choice`, `number`, `text` or `command`. A `command` setting shows a warning: it runs on
  the person's machine.
- Your plugin runs outside the lock: its writes work. Agents your plugin starts (a coder, say) are
  not Elaia's: lock them yourself. `ELAIA_LOCKED_PATHS` in your env is a JSON list of Elaia's own
  paths to lock for them too.
- A ticket's `rulesToDecide` (below) lists rules its agents learned that wait for the person.

### Other shapes

From `src/server/services/workflow/pluginCalls.ts` and `src/shared/ticket.ts`:

```ts
TicketBrief  = { id, title, brief, epic: { title, file, sources: string[] } | null }
TicketPlace  = { id, title, worktree: string | null, branch: string | null }
TokenRow     = { ticket, runs, durationMs, tokensIn, tokensOut, tokensCacheRead?, tokensCacheWrite? }
```

## 7. The ticket

One shape for every tool (`src/shared/ticket.ts`). Map your tool's states onto it.

```
new ─► planning ─► planned ─► building ─► checking ─► reviewing ─► testing ─► ready ─► pushed ─► closed
                                                                                          └──► cancelled (any time)
```

| Field                  | Meaning                                                                                                                                                                                                                                                                 |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                   | Safe name: letters, digits, `.`, `_`, `-`; starts with a letter or digit; no `..`; at most 200 characters. Not `project`, and not starting with `epic-` or `todo-` (Elaia's own chats).                                                                                 |
| `title`                | Text or `null`.                                                                                                                                                                                                                                                         |
| `created`              | A **full ISO timestamp** (`2026-10-13T09:41:00.000Z`) or `null`. A ticket made during a main-chat turn moves to its own chat only when `created` falls in that turn (and it has no spec yet).                                                                           |
| `stage`                | One of the stages above. Use the closest one.                                                                                                                                                                                                                           |
| `summary`              | Your tool's own one line about the ticket. Shown as the ticket's tooltip in the tree, and told to its chat. Name extra steps of your tool here ("checking the docs").                                                                                                   |
| `working`              | `true` while a background run is on. Elaia shows "Working" and no buttons.                                                                                                                                                                                              |
| `waitsForYou`          | Why your tool stopped and needs the person, in plain words. Report a coder that died here too. When a new reason comes, Elaia wakes the ticket's chat once, and the chat tells the person. `null` when it does not.                                                     |
| `builder`              | `idle`, `running`, `stalled`, `done` or `failed`. While `running` or `stalled`, the ticket's chat may read but **not edit**, unless `coder` is `in-chat`.                                                                                                               |
| `commits`              | One line per commit the coder made.                                                                                                                                                                                                                                     |
| `checks`               | `passed`, `failed` or `null` (not run).                                                                                                                                                                                                                                 |
| `review`               | `{ state: none \| running \| clean \| blocking, findings: string[] }`.                                                                                                                                                                                                  |
| `criteria`             | Acceptance criteria `{ id, text }`, if your tool has them. Elaia checks the shape and does not show them.                                                                                                                                                               |
| `qa`                   | `{ state: none \| running \| passed \| failed, results: { id, result: pass \| fail \| cannot, evidence }[], unchecked?: string[] }`. Elaia counts `results` for its "QA done" chat line. `unchecked`: the criteria a passed QA did not check; Elaia does not show them. |
| `started`              | `true` once `start-work` made the worktree. Before that, the ticket is still being planned.                                                                                                                                                                             |
| `specPath`, `planPath` | Paths relative to the main checkout, or `null`. The ticket chat shows the spec's first paragraph at the top. **Build** needs `specPath` (section 5, `planFile`).                                                                                                        |
| `worktree`             | The worktree's **absolute** path, or `null`. A ticket chat works there once it exists.                                                                                                                                                                                  |
| `branch`, `prUrl`      | Or `null`. With `prUrl`, the right column says "merge it on GitHub, then close".                                                                                                                                                                                        |
| `appUrl`               | Where the ticket's app runs **now** (`http://` or `https://`), or `null`. The right column shows **Open the app** with it. Optional: an older plugin sends none.                                                                                                        |
| `step`                 | Optional. The `id` of your `stages` item this ticket is at, or `null`.                                                                                                                                                                                                  |
| `usedSteps`            | Optional. The `id`s of your optional `stages` this ticket used. None: `[]`.                                                                                                                                                                                             |
| `rulesToDecide`        | Optional. Rules the ticket's agents learned that wait for the person, as plain lines. Not empty: **Close ticket** becomes **Close, keep the rules** and **Close, drop the rules** (`close` gets `keep`). None: `[]`.                                                    |

A full ticket, as Elaia accepts it:

```json
{
  "id": "2026-10-13-add-csv-export",
  "title": "Add CSV export",
  "created": "2026-10-13T09:41:00.000Z",
  "stage": "building",
  "summary": "the coder is writing the export",
  "working": true,
  "waitsForYou": null,
  "builder": "running",
  "commits": ["add the CSV writer"],
  "checks": null,
  "review": { "state": "none", "findings": [] },
  "criteria": [{ "id": "AC1", "text": "The orders page has an Export button." }],
  "qa": { "state": "none", "results": [] },
  "started": true,
  "specPath": "docs/mytool/2026-10-13-add-csv-export/spec.md",
  "planPath": "docs/mytool/2026-10-13-add-csv-export/plan.md",
  "worktree": "/Users/me/code/shop/.mytool/worktrees/2026-10-13-add-csv-export",
  "branch": "mytool/2026-10-13-add-csv-export",
  "prUrl": null
}
```

**`builder`:** say `stalled` only while the coder may still come back. Once it is dead, say
`failed`, or the chat stays read-only.

**Who decides `ready`:** your plugin. Elaia shows **Create the PR** on `ready`, and rings a VS Code
notification once, when the stage becomes `ready`. So set `ready` only when **all** of your tool's checks passed **on
the current code**. If new commits came after the last check, the ticket is not `ready`.

### The buttons when a ticket needs the person

Elaia keeps one notebook per ticket (your facts, and when it told the person about a stop). The
top of the right column shows what fits now, from that notebook:

1. The worktree folder is gone (`worktree` set, no such folder, on two looks in a row) → one plain line, **Close ticket** and **Cancel ticket**.
2. `ready` or `pushed`, with a `prUrl` (now, or ever before) → **Close ticket** and the pull request link. **Create the PR** never shows then.
3. `pushed`, no `prUrl` → **Close ticket**. The person can ask the chat to merge, in words.
4. `ready` → **Create the PR** (your `push-prompt`), **Open the app** (with `appUrl`).
5. Not started, a `specPath`, a plan file with something in it → **Build**, a link to the plan, and its goal and task count.

Nothing shows while `working` is true. While a turn or a pressed step runs, the buttons do not
show. A button is not a chat line: when the ticket moves on, it simply goes. A **Build** that could
not start says why in the chat, and its button stays.

**The chat stays quiet.** Status (steps, commits, checks, review findings) shows in the right panel from your ticket, not in the chat.

**Rule for your texts:** the person must always know what to do next. In `chatRules`, `plan-prompt`
and `ticket-rules`, point to a button, or say in your `waitsForYou` words what the person must do.

### Finished runs

`runs` answers, per ticket id, the background runs that **ended**:

```ts
{ role: 'build' | 'review' | 'qa', key: 'build-1700000000000', startedAt: '1700000000000',
  log: '/absolute/path/to/its/log', exitCode: 0 }
```

- `role`: Elaia names `build` "Build", `review` "Review" and `qa` "QA". Any other role shows as
  is, so map your extra runs onto these three (a second reviewer is `review`).
- `key` must be unique per run and never change. Use only letters, digits, `.`, `_` and `-`:
  Elaia marks a run it has seen under a safe form of the key.
- `log` must be an absolute path to a regular file. Elaia reads its end once, for the run's cost
  and the plan's limits. A symlink or anything else is not read.
- `exitCode: 0` means it worked. Any other code, or `null`, shows as "stopped with an error".
  Report a run that was killed, or ended with no code, as `null`.
- Runs that ended before Elaia first saw a ticket are marked quietly, as history.

## 8. A ticket's life in Elaia

```
 main chat ──(your tool's create command, when the person asks)──► ticket appears in `tickets`
     │          (created in this turn → it moves to its own chat)
     ▼
 ticket chat ── plan-prompt ──► person + agent write spec + plan (planFile, in the main checkout)
     │
     ▼  [Build]
 cannot-run-alone → start-work → build-prompt turn   (coder outside the chat, or in it: `coder`)
     │   the ticket waits for the person → its chat says why
     ▼  [Create the PR]
 push-prompt turn → stage pushed, prUrl
     │
     ▼  [Close ticket]
 close { id } → ticket leaves `tickets` → the chat goes into the repo; Elaia's own copies go
```

## 9. Test it

1. **Handshake by hand.** Send the handshake, keep stdin open 3 seconds, then stop:

   ```sh
   { printf '%s\n' \
       '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}' \
       '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
       '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}' \
       '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"describe","arguments":{"project":"","args":{}}}}'
     sleep 3; } | my-tool-plugin
   ```

   It must print 3 replies, with ids 1, 2 and 3, in those 3 seconds. Your plugin may keep running
   after that. That is fine: press Ctrl-C. The exit code does not matter.

2. **Shapes.** Check your answers against Elaia's schemas in your tests: parse each answer with
   `RESULTS[tool]` from `src/server/services/workflow/pluginCalls.ts`.
3. **A real repo.** Call `detect` and `tickets` with a real project path. Check the stages look
   right.
4. **In Elaia.** Add your plugin to `elaia.plugins`, add a project, and walk one ticket through
   section 8.

`test/fixtures/fake-mcp-plugin.mjs` is a **test double**, not an example to copy. It answers
each tool from a JSON file a test writes. Its quiet answers differ from Elaia's defaults: for
example, it answers `start-work` and `close` with `code: 0`, where Elaia's default refuses them.

## 10. Checklist

- [ ] `describe` works with `project: ""` and with no env variables set.
- [ ] The plugin keeps running after the handshake, and works from any working folder.
- [ ] Nothing but MCP messages on stdout.
- [ ] Every answer is `structuredContent: { result }` and passes Elaia's schema.
- [ ] Errors, bad arguments too, are `isError: true` with words a person can act on.
- [ ] `detect` is offered, and says `true` only where your tool is set up.
- [ ] Ticket ids are safe names, and not `project`, `epic-…` or `todo-…`.
- [ ] `created` is a full ISO timestamp. `worktree` is absolute. Paths in `describe` are relative.
- [ ] `ticket` returns ended tickets with stage `closed` or `cancelled`.
- [ ] Run keys use safe characters. Killed runs have `exitCode: null`.
- [ ] `ready` only when all checks passed on the current code.
- [ ] Your build step never pushes.
- [ ] `coder` is `in-chat` if your tool starts its coder from the chat. Otherwise leave it out.
- [ ] `chatRules` say what to do for "set up this project", and that only setup's own files are
      committed.
- [ ] Every tool you leave out is fine: Elaia uses its default and says nothing.
- [ ] The README says how to install the plugin and which env variables it reads.

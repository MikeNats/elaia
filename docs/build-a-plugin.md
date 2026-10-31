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
- Each Elaia question is **one MCP tool**: 21 of them. `describe` is in section 5, the other 20
  are in section 6.
- **Only `describe` is required.** Every other tool is optional. Leave one out, and Elaia uses
  its default (section 6) and goes on with **no error and no message**: that feature is just
  off. So start small, and add tools one by one.
- Elaia calls a tool with `{ project, args }`. You answer `{ result }`.
- Your tool does not need to know Elaia. Only the plugin does.
- The plugin can be written in any language that has an MCP server library.

The contract lives in this repo:

| File                                           | What it holds                                               |
| ---------------------------------------------- | ----------------------------------------------------------- |
| `src/server/services/tools/calls/calls.ts`     | `CONTRACT = 4`, the 22 tool names, the input shape          |
| `src/server/services/tools/calls/describe.ts`  | what `describe` must answer                                 |
| `src/server/services/tools/calls/answers.ts`   | the answer shape of every tool, and which tools are long    |
| `src/shared/ticket.ts`                         | the ticket shape, stages, finished runs                     |
| `src/shared/tool.ts`                           | setup steps and replies, command results, trust items       |
| `src/shared/chatLine.ts`                       | `isSafeName` and the reserved names that `ticket.ts` checks |
| `src/server/services/tools/calls/spellings.ts` | a helper for block rules (section 5)                        |

A TypeScript plugin can copy these 7 files into its own folder. They need only `zod`
(Elaia uses zod 4). Fix their imports after you copy them:

- They import with Elaia's `@/` path alias. Change it to relative paths.
- `results.ts` imports `@/shared`, Elaia's index file, which pulls in more files.
  Point it at your copies of `ticket.ts` and `tool.ts` instead.
- `ticket.ts` imports `./thread`, so keep `thread.ts` next to it.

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
    worktreesDir: '.mytool/worktrees',
    docsDir: 'docs/mytool',
    lockedFiles: [],
    lockedOutsideMain: [],
    allowedTools: [],
    blocked: {
      planning: [],
      creating: [],
      shared: [],
      pushing: [],
      building: [],
      closing: [],
      otherTicket: [],
    },
    chatRules: '',
    newTicketRules: '',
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

Elaia's MCP client calls itself `elaia`, with version `2` (the contract number).

## 3. How Elaia runs your plugin

### Registering it

The person adds it once, on their machine. Then every project can use it.

1. They add a project in Elaia. A card in its **main chat** asks which workflow tool it uses.
   It lists the plugins Elaia already knows, and **None**. When exactly one of them says (with
   `detect`) that it is set up in this repo, the card offers that one. Elaia never picks by itself.
   The card waits at most 5 seconds for each plugin. A slower one is listed as "still starting".
2. They type the plugin's command in that main chat, for example `my-tool-plugin`
   or `node "/path/to/plugin.js" --flag`.
3. Nothing runs yet. A card asks **"Run this as the workflow tool plugin?"** with **Run it**
   and **Cancel**. The chat agent never sees that line.
4. On **Run it**, Elaia runs the handshake (below) at once.
   - It works: Elaia saves the plugin on this machine, under the `id` from `describe`, and uses
     it for this project.
   - It fails: the chat shows why. The person can type another command, or press **None**.

More about a typed command:

- The line is split on spaces. `"..."` or `'...'` keep spaces inside one argument.
- A typed command gets **no env of its own**. So `describe` must work without your env variables.
- Typing a new command for an id Elaia already has replaces the old one. The old process stops.

They can also list it in VS Code **User** settings:

```json
"elaia.plugins": [
  { "id": "mytool", "command": "my-tool-plugin", "args": [], "env": { "MYTOOL_BIN": "/opt/mytool/bin/mytool" } }
]
```

- Only the User value counts. A repo's own `.vscode/settings.json` cannot add a plugin.
- `id` and `command` must not be empty. A wrong entry makes Elaia say "Elaia settings are not
  valid", with the setting's name, until it is fixed.
- For an entry here, Elaia uses **this** `id`, not the `id` from `describe`.
- An entry with the id of a saved plugin and a `command` replaces that plugin.
- An entry with the id of a saved plugin and no `command` only adds `env` to that plugin.
  This is how a person gives a typed plugin its env variables.
- An entry with no `command` and an id no plugin has is not used. The pick card says so.
- A plugin taken out of the settings, or given a new `env`, stops on the next full refresh
  (within a minute). A plugin is never stopped while its handshake still runs.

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
- Elaia's own retry waits 60 seconds. A command the person types and runs is tried at once.
- Every project that uses this plugin waits for the person again: its main chat shows the pick
  card with the problem. The person types the command again (it replaces the broken one) or picks
  another tool. Until then no chat of that project starts an agent.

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
- **One process per window.** Every open VS Code window starts its own plugin process and
  refreshes on its own. So two processes of your plugin may work on the same repo at the same
  time. Keep your files safe for that.
- **Restarts:** if your plugin stops, Elaia starts it again on the next call. It does not ask
  `describe` again.
- **Stopping:** Elaia closes stdin, then sends SIGTERM after 2 seconds, then SIGKILL after 2 more.
  This happens when VS Code closes, a window reloads, a handshake fails, or the plugin's command
  or env changes. So start long background runs (the coder, review, QA) **detached**, so they
  do not die with the plugin.
- **Time limits:** 150 seconds per call. These calls get 6 hours, because they can run checks,
  tests, a dev server or an install: `start-work`, `setup-next`, `setup-answer`, `close`, `cancel`.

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
- **Setup replies** carry their own words: the `said` lines (section 6, Setup).

## 5. `describe`: what the plugin says about itself

Called once, in the handshake. Paths are relative to a project.

| Field                 | What Elaia does with it                                                                                                                                                                                                                                                   |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                  | Your plugin's short id: a safe name (letters, digits, `.`, `_`, `-`), and not `none` (the pick for no tool). A typed plugin is saved under it, and each project saves the id of its tool. Keep it the same across versions: a project whose saved id is gone has no tool. |
| `name`                | Shown to the person: "This repo uses My tool".                                                                                                                                                                                                                            |
| `watch`               | `{ dir, files }`: the folder where your tool writes when a ticket moves, and a regex (text, no flags) for the paths that count. Paths are **relative to `dir`**. The folder must exist; Elaia looks for it at start and once a minute. `null`: timer only (60 s).         |
| `worktreesDir`        | Where your ticket worktrees live. The main chat and epic chats may only read there.                                                                                                                                                                                       |
| `docsDir`             | Where your tool keeps its docs (specs, plans). A ticket chat that works in its worktree also gets this folder of the main checkout (`--add-dir`). `elaia recall` searches it.                                                                                             |
| `lockedFiles`         | Files **no chat** may edit, because changing them could make your tool run anything (your config, say).                                                                                                                                                                   |
| `lockedOutsideMain`   | Files ticket and epic chats may not edit. The main chat may, because setup writes them.                                                                                                                                                                                   |
| `allowedTools`        | Claude permission rules for your tool's own commands that chats may run without asking, e.g. `Bash(mytool status:*)`.                                                                                                                                                     |
| `blocked.planning`    | Commands that start a worktree or a coder. Blocked in the main chat, in epic chats, and in a ticket chat that is still planning. Only Elaia's **Build** button does this.                                                                                                 |
| `blocked.creating`    | Commands that make a ticket. Blocked in ticket and epic chats.                                                                                                                                                                                                            |
| `blocked.shared`      | Commands that act on every ticket. Blocked in ticket and epic chats.                                                                                                                                                                                                      |
| `blocked.pushing`     | Commands that push or open a pull request. Blocked everywhere, except in the turn the **Push** button starts.                                                                                                                                                             |
| `blocked.building`    | Commands that move a ticket on (build, review, test). Blocked in every chat, except in the turn the **Build** button starts.                                                                                                                                              |
| `blocked.closing`     | Commands that close or cancel a ticket. Blocked in every chat, in every turn: Elaia's **Close** and **Cancel** buttons run them through your `close` and `cancel`.                                                                                                        |
| `blocked.otherTicket` | Rules with `{id}`. In a ticket chat, Elaia fills `{id}` with every **other** ticket's id, so a chat keeps to its own ticket.                                                                                                                                              |
| `chatRules`           | Text added to every chat's system prompt: how the agent may use your tool.                                                                                                                                                                                                |
| `newTicketRules`      | Text for the main chat: how to make **one** ticket with your tool. (For many tickets, the main chat writes an epic and Elaia makes the tickets with `create`.)                                                                                                            |
| `planFile`            | Where the planning chat writes a ticket's plan, with `{id}`. Relative to the **main checkout**. Elaia does not tell the agent this path: your `plan-prompt` must. **Build** shows once `specPath` is set and this file exists and is not empty.                           |
| `stages`              | Optional. Your tool's own steps, in order, as `{ id, label }`, with **plain labels** ("Plan", "Review"). Elaia draws them on the right panel and marks the ticket's `step`. None: no strip.                                                                               |

Locked files are a guard, not a sandbox: Elaia blocks the edit tools there, not every shell
command that could write. Your tool should not trust those files blindly either.

**Block rules** are Claude permission rules, matched as **text**. An agent can write one command
in many ways: `mytool push`, `/usr/local/bin/mytool push`, `env X=1 mytool push`,
`timeout 60 mytool push`, `sh -c "mytool push"`. Block every way you can.
`src/server/services/tools/calls/spellings.ts` helps:

```ts
spellings(headsOf('mytool'), 'push *');
// Bash(mytool push *), Bash(*/mytool push *), Bash(env *mytool push *), Bash(xargs *mytool push *)
```

Add more heads, and the bare form with nothing after the command:

```ts
const heads = [
  ...headsOf('mytool'),
  'timeout *mytool',
  'nice *mytool',
  'npm exec *mytool',
  'npx *mytool',
  'sh -c *mytool',
  'bash -c *mytool',
];
const pushing = [...spellings(heads, 'push *'), ...spellings(heads, 'push')];
```

Text can never catch every spelling. For example, `T=other-id; mytool step $T` hides the id in
a variable, so no `otherTicket` rule sees it. If a rule really matters, make your tool refuse
the command too.

## 6. The tools

"Default" is what Elaia uses when you do not offer the tool. In the default, the feature is off,
and Elaia says nothing about it. "Refused" means Elaia answers it with a failed command result,
and nothing runs. Only a button the person pressed shows that refusal.

### Tickets

| Tool            | `args`                | Answer                    | When Elaia calls it                                                                                                                                                                                                                                                          | Default                      |
| --------------- | --------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| `detect`        | —                     | `{ installed }`           | Adding a project (is your tool set up in this repo?), and **every refresh**. `false` hides the tickets.                                                                                                                                                                      | `{ installed: false }`       |
| `tickets`       | —                     | `Ticket[]`                | Every refresh: the **open** tickets. A ticket that leaves this list counts as ended, unless `ticket` still returns it open. One bad ticket makes the whole answer fail.                                                                                                      | `[]`                         |
| `ticket`        | `{ id }`              | `Ticket \| null`          | One fresh ticket: when a ticket left `tickets`, to learn closed or cancelled, and for epics. Return the ended ticket with stage `closed` or `cancelled` (below).                                                                                                             | `null`                       |
| `create`        | `{ idea }`            | `{ id }`                  | Making each ticket of an epic. `idea` is the ticket title. The id must follow the ticket id rules (section 7).                                                                                                                                                               | refused                      |
| `start-work`    | `{ id }`              | command result            | **Build** button, step 1: make the worktree and register the plan.                                                                                                                                                                                                           | refused                      |
| `answer`        | `{ id, ask, choice }` | `{ said, prompt }`        | The person picked an answer to your ticket's question (`asks`, section 7). `said`: lines to show. `prompt`: one agent turn in the ticket chat, or `null`.                                                                                                                    | `{ said: [], prompt: null }` |
| `runs`          | `{ ids, copied }`     | `{ [id]: FinishedRun[] }` | Every refresh: background runs that ended, per ticket.                                                                                                                                                                                                                       | `{}`                         |
| `rules-to-keep` | `{ id }`              | `RuleToKeep[]`            | **Close ticket**, first: the rules your tool learned in this ticket that wait for the person's Keep or Drop. Each is `{ id, text, from }`; `from` is `you` or `agent`; `id` is a plain name. Elaia shows one card and keeps nothing by a guess. Reads only: no Trust needed. | `[]`                         |
| `close`         | `{ id, rules? }`      | command result            | **Close ticket**: the work is merged; remove the worktree. Refuse with words if it is not safe. `rules` is `{ keep, drop }`: the person's answer for each rule `rules-to-keep` gave. Refuse a `rules` that does not name each waiting rule once.                             | refused                      |
| `cancel`        | `{ id }`              | command result            | Drop a ticket and its work.                                                                                                                                                                                                                                                  | refused                      |
| `tokens`        | —                     | `TokenRow[]`              | Every refresh, for the usage bar: tokens your background runs spent, per ticket.                                                                                                                                                                                             | `[]`                         |

**`ticket` and ended tickets:** for a ticket that ended, return it with stage `closed` or
`cancelled`. `null` means "closed" for the ticket's chat, but an epic waits for ever on a
ticket it cannot see end. Return `null` only for an id you do not know.

### Chats

| Tool               | `args`                    | Answer         | When Elaia calls it                                                                                                                                                              | Default  |
| ------------------ | ------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `plan-prompt`      | `{ ticket: TicketBrief }` | text           | A ticket's own chat starts: the prompt that plans it with the person (questions, spec, plan). Name the spec path and the plan path (`planFile`) here.                            | `''`     |
| `ticket-rules`     | `{ place: TicketPlace }`  | text           | Every ticket-chat turn: which ticket and worktree this chat belongs to.                                                                                                          | `''`     |
| `push-prompt`      | `{ id }`                  | text           | **Push** button: the one turn that may run your `blocked.pushing` commands.                                                                                                      | `''`     |
| `build-prompt`     | `{ id }`                  | text           | **Build** button, step 2: the words the ticket's chat runs. The chat waits for the whole build: coder, review, test. The one turn that may run your `blocked.building` commands. | `''`     |
| `base-branch`      | —                         | text           | Diffs, and the **Merge it** button: the branch a ticket is compared with and merged into.                                                                                        | `'main'` |
| `agent-command`    | —                         | text or `null` | Agents that are not Claude: your tool's default agent command.                                                                                                                   | `null`   |
| `cannot-run-alone` | —                         | text or `null` | Before **Build**, and on every refresh (for epics): why tickets cannot run on their own here yet, in words for the person. `null` = they can.                                    | `null`   |

### Setup

Your plugin **leads** setup. Elaia knows no setup step. It only asks "what next?", shows your
answer, and sends back what the person picked.

```
Elaia ──► setup-next   { answers, go, platform }                 ──► { said, step }
Elaia ──► setup-answer { answers, go, platform, id, choice }     ──► { said, step }

step = { kind: 'ask',   id, text, choices: [{ id, label }] }   one card, one button per choice
     | { kind: 'agent', id, prompt }                           the main chat runs the prompt
     | { kind: 'done' }                                        set up
     | { kind: 'stop' }                                        nothing more now (skipped)
```

| Tool           | `args`                                  | Answer       | When Elaia calls it                                                                                 | Default                                |
| -------------- | --------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `setup-next`   | `{ answers, go, platform }`             | `SetupReply` | The project has its tool and is trusted, the main chat has no open card, and setup has not ended.   | `{ said: [], step: { kind: 'done' } }` |
| `setup-answer` | `{ answers, go, platform, id, choice }` | `SetupReply` | The person pressed a button on your `ask` card. Do the work for that answer, then say what is next. | the same                               |

**What Elaia sends:**

- `answers`: every answer so far in this setup, by step id: `{ "start": "yes", "persona": "none" }`.
  An `agent` step is in it as `"ran"` once its chat turn ended. **Your plugin keeps no memory:**
  work out the next step from `answers` and from the repo's files.
- `go: true`: the person already said yes to setting up (they picked your tool as Elaia's
  default workflow). Do not ask "Set up?" again.
- `platform`: the person's agent platform, for example `claude`.
- `id`, `choice` (only `setup-answer`): the step and the button the person pressed.

**What you answer:** `{ said, step }`.

- `said`: lines to show first, in order. Markdown. Say what you did: `"Installed."`,
  `"Setup committed (abc123)."`. Put an error here too, in plain words.
- `step`: what comes next.
  - `ask`: one card. `text` is Markdown. Each choice is one button: `label` is shown, `id` comes
    back as `choice`. Ids use letters, digits, `_`, `.` and `-` only (no `:`).
  - `agent`: Elaia runs `prompt` as a turn of the main chat, so the agent can talk with the
    person. When the turn ends, Elaia asks `setup-next` again, with `answers[id] = "ran"`.
    If the agent asked the person something, Elaia waits for their answer first.
  - `done`: setup is finished. Elaia says "Setup is complete. Tell me the next feature or epic."
    (only when something happened in this setup).
  - `stop`: the person skipped setup. Elaia says nothing more and asks again after a restart.

**Rules:**

- Ask **one thing per card**. Elaia shows one card at a time.
- Before the person says yes, **change nothing**. Your first `ask` should be the yes/no
  (unless `go` is true). With nothing to do, answer `done` at once: Elaia then says nothing.
- **Commit what setup wrote** before you answer `done`, with a short message (`Set up my-tool`),
  and only your own files. Tickets only see committed files. Do not ask the person to commit.
- An answer the person already gave never comes back: do not ask it again.
- Your answer to `setup-answer` may be another `ask`, an `agent` step, or `done`.

**Example: a whole setup.**

```
setup-next   { answers: {} }                       → ask   start   "Set up my-repo?"  [Set up] [Skip]
setup-answer { id: start, choice: yes }            → said ["Installed."]
                                                     ask   persona "How should answers read?"  [short] [None]
setup-answer { id: persona, choice: short, ... }   → said ["Persona: short."]
                                                     agent checks  "Ask the person which command runs the tests…"
   (the chat turn ends)
setup-next   { answers: { start, persona, checks: "ran" } }
                                                   → said ["Setup committed (abc123)."]
                                                     done
```

### Trust: what runs before the person presses Trust

| Tool          | `args` | Answer       | When Elaia calls it                                                                                                                                        | Default |
| ------------- | ------ | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `trust-items` | —      | `Runnable[]` | The **Trust** card: what this repo can make run through your tool (`{ file, what, run }`). Elaia trusts a hash of **all** items, so any change asks again. | `[]`    |

A repo can hold files that make your tool run commands. So Elaia splits your tools in two.

These are called **before** the person trusts the repo. They must **only read** (files, your
tool's own state). They must **never run the repo's code**: no scripts, hooks, checks, installs
or dev servers.

`describe`, `detect`, `tickets`, `ticket`, `runs`, `tokens`, `base-branch`, `agent-command`,
`cannot-run-alone`, `plan-prompt`, `ticket-rules`, `push-prompt`, `trust-items`.

These are refused until the person presses **Trust** (and again after the trust items change):

`setup-next`, `setup-answer`, `create`, `start-work`, `close`, `cancel`.

`trust-items` is called **often**: on every refresh, before every call of the second list, and
before every chat turn. Keep it fast. Read files; run nothing.

Elaia keeps its own store (saved plugins, what was trusted) out of the chats' reach.
You need to do nothing for that.

### Other shapes

From `src/shared/tool.ts` and `src/shared/ticket.ts`:

```ts
TicketBrief  = { id, title, brief, epic: { title, file, sources: string[] } | null }
TicketPlace  = { id, title, worktree: string | null, branch: string | null }
SetupReply   = { said: string[], step: SetupStep }
SetupStep    = { kind: 'ask', id, text, choices: SetupChoice[] } | { kind: 'agent', id, prompt }
             | { kind: 'done' } | { kind: 'stop' }
SetupChoice  = { id, label }              // id: letters, digits, _ . - (no ':')
Runnable     = { file, what, run }        // file: relative to the project
TokenRow     = { ticket, runs, durationMs, tokensIn, tokensOut, tokensCacheRead?, tokensCacheWrite? }
```

## 7. The ticket

One shape for every tool (`src/shared/ticket.ts`). Map your tool's states onto it.

```
new ─► planning ─► planned ─► building ─► checking ─► reviewing ─► testing ─► ready ─► pushed ─► closed
                                                                                          └──► cancelled (any time)
```

| Field                  | Meaning                                                                                                                                                                                                                                |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                   | Safe name: letters, digits, `.`, `_`, `-`; starts with a letter or digit; no `..`; at most 200 characters. Not `project`, and not starting with `epic-` or `todo-` (Elaia's own chats).                                                |
| `title`                | Text or `null`.                                                                                                                                                                                                                        |
| `created`              | A **full ISO timestamp** (`2026-10-13T09:41:00.000Z`) or `null`. A ticket made during a main-chat turn moves to its own chat only when `created` falls in that turn (and it has no spec yet).                                          |
| `stage`                | One of the stages above. Use the closest one.                                                                                                                                                                                          |
| `summary`              | Your tool's own one line about the ticket. Shown as "Now: …" and in tooltips. Name extra steps of your tool here ("checking the docs").                                                                                                |
| `working`              | `true` while a background run is on. Elaia shows "Working" and no buttons.                                                                                                                                                             |
| `waitsForYou`          | Why your tool stopped and needs the person, in plain words. The **Build again** card shows it. `null` when it does not.                                                                                                                |
| `builder`              | `idle`, `running`, `stalled`, `done` or `failed`. While `running` or `stalled`, the ticket's chat may read but **not edit**.                                                                                                           |
| `commits`              | One line per commit the coder made.                                                                                                                                                                                                    |
| `checks`               | `passed`, `failed` or `null` (not run).                                                                                                                                                                                                |
| `review`               | `{ state: none \| running \| clean \| blocking, findings: string[] }`.                                                                                                                                                                 |
| `criteria`             | Acceptance criteria `{ id, text }`, if your tool has them.                                                                                                                                                                             |
| `qa`                   | `{ state: none \| running \| passed \| failed, results: { id, result: pass \| fail \| cannot, evidence }[], unchecked?: string[] }`. `unchecked`: the criteria a passed QA did not check; the Done card asks the person to test those. |
| `started`              | `true` once `start-work` made the worktree. Before that, the ticket is still being planned.                                                                                                                                            |
| `specPath`, `planPath` | Paths relative to the main checkout, or `null`. The ticket chat shows the spec's first paragraph at the top. **Build** needs `specPath` (section 5, `planFile`).                                                                       |
| `worktree`             | The worktree's **absolute** path, or `null`. A ticket chat works there once it exists.                                                                                                                                                 |
| `branch`, `prUrl`      | Or `null`. With `prUrl`, the card says "merge it on GitHub, then close".                                                                                                                                                               |
| `appUrl`               | Where the ticket's app runs **now** (`http://` or `https://`), or `null`. The Done card shows **Open the app** with it. Optional: an older plugin sends none.                                                                          |
| `step`                 | Optional. The `id` of your `stages` item this ticket is at, or `null`.                                                                                                                                                                 |
| `asks`                 | Optional. Your tool's **question** while it waits: `{ id, text, choices: { id, label }[] }` (1–5 choices; ids are safe names). Elaia shows it as one card; the pick goes to `answer`. `null`: no question.                             |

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

**Who decides `ready`:** your plugin. Elaia shows **Push it** on `ready`, and its text says the
review is clean and QA is done. So set `ready` only when **all** of your tool's checks passed **on
the current code**. If new commits came after the last check, the ticket is not `ready`.

### The card when a ticket needs the person

Elaia keeps one notebook per ticket (your facts, the person's presses, the cards it showed) and
makes the ticket chat's one card from it:

1. `asks` → **your question**, with **your answers** as buttons. The pick goes to `answer`. One card per `asks.id`: keep the id while it is the same question; its words may change. Once the person answers, it is not shown again until your facts change (`stage`, `prUrl`, `asks.id` or `waitsForYou`). An `answer` that fails does not count: the question card comes back. If the person answered and nothing new came, a started ticket (`planned` to `testing`) gets **Build again**.
2. `ready` or `pushed`, with a `prUrl` (now, or ever before) → **Close ticket**: the pull request is open. **Create the PR** never shows then.
3. `pushed`, no `prUrl` → **Merge it** + **Close ticket**.
4. `ready` → **Done**: the review and QA result, the steps QA did not check (`qa.unchecked`), **Open the app** (with `appUrl`), and **Create the PR** (your `push-prompt`).
5. Started, `planned` to `testing`, nothing running, no `asks` → **Build again**, with your `waitsForYou` words as the reason.
6. Not started, a written plan → the plan card with **Build**.
7. A **Build** that could not start (no coder, not trusted, no worktree) → the reason, with **Try again**, until the ticket no longer needs a Build.

Nothing shows while `working` is true, or while a turn or a pressed step runs. When the ticket
moves on, an old card that no longer fits goes away. Every button is in the chat; the right
panel only shows information.

**Ask the person.** When your tool stops and the person must choose, send
`asks` with the choices in plain words ("Keep the old plan", "Use the new plan"). Your `answer` does
what the pick means. The person can also type a choice's own label (any case). A choice
labelled **Yes** or **No** also takes `y` or `n`.

**An answer starts no background job.** Nothing would wait for it, and **Close** would not know
it runs. When a pick means more work, send no question: leave the ticket not ready with your
`waitsForYou` reason. The person presses **Build again**, and that turn waits for the work.

**The chat stays quiet.** Status (stage, checks, QA per criterion, review findings) shows in the right panel from your ticket, not in the chat. A finished run's `lastWords` is the one message the chat shows for it.

**Rule for your texts:** the person must always know what to do next. In `chatRules`, `plan-prompt`
and `ticket-rules`, never tell the person to type a command that your `blocked` rules block.
Point to a button, or say in your `waitsForYou` words what the person must do.

### Finished runs

`runs` answers, per ticket id, the background runs that **ended**:

```ts
{ role: 'build' | 'review' | 'qa', key: 'build-1700000000000', startedAt: '1700000000000',
  log: '/absolute/path/to/its/log', exitCode: 0, lastWords: 'All tests pass.' }
```

- `role`: Elaia names `build` "Coder", `review` "Review" and `qa` "QA". Any other role shows as
  is, so map your extra runs onto these three (a second reviewer is `review`).
- `key` must be unique per run and never change. Use only letters, digits, `.`, `_` and `-`:
  Elaia files the copy under a safe form of the key, and `copied` lists that safe form.
- `copied` lists the keys Elaia already has. You may leave those runs out.
- `log` must be an absolute path to a regular file. Elaia copies it once. A symlink or anything
  else is not copied: Elaia keeps a short note instead. A missing log is tried again on the next
  refresh.
- `exitCode: 0` means it worked. Any other code, or `null`, shows as "stopped with an error".
  Report a run that was killed, or ended with no code, as `null`.
- `lastWords` (or `null`): the run's closing words. They are the chat's message for that run;
  "Coder finished." goes to the activity. With no `lastWords`, the chat shows that line.
- Runs that ended before Elaia first saw a ticket are copied quietly, as history.

## 8. A ticket's life in Elaia

```
 main chat ──(your tool's create command, from newTicketRules)──► ticket appears in `tickets`
     │          (created in this turn → it moves to its own chat)
     ▼
 ticket chat ── plan-prompt ──► person + agent write spec + plan (planFile, in the main checkout)
     │
     ▼  [Build]
 cannot-run-alone → start-work → build-prompt turn   (the chat waits: coder, review, test)
     │   your tool stops and asks → asks card → [the person's pick] → answer
     │   not ready, nothing running → [Build again]
     ▼  [Create the PR]
 push-prompt turn → stage pushed, prUrl
     │
     ▼  [Close ticket]
 rules-to-keep → rules card: [Keep] / [Drop] per rule   (no rules: no card)
 close { id, rules } → ticket leaves `tickets` → the chat goes into the repo; Elaia's own copies go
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
   `RESULTS[tool]` from `src/server/services/tools/calls/answers.ts`.
3. **A real repo.** Call `detect` and `tickets` with a real project path. Check the stages look
   right.
4. **In Elaia.** Add a project, type your plugin command in its main chat, press **Run it**, and
   walk one ticket through section 8.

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
- [ ] `close` with `rules` keeps exactly the rules in `keep`, and refuses a `rules` that does not name each waiting rule once.
- [ ] Run keys use safe characters. Killed runs have `exitCode: null`.
- [ ] `ready` only when all checks passed on the current code.
- [ ] Your build step never pushes, and `blocked.building` lists every command that moves a ticket on.
- [ ] `answer` starts no background job; more work goes through **Build again**.
- [ ] The tools called before Trust only read. `trust-items` is fast.
- [ ] Setup: one question per card, nothing changed before the person says yes, your own files
      committed before `done`, and no memory kept in the plugin (only `answers`).
- [ ] Every tool you leave out is fine: Elaia uses its default and says nothing.
- [ ] Every way to spell a blocked command is blocked, and the tool refuses what matters most.
- [ ] No text tells the person to type a blocked command.
- [ ] The README says how to install the plugin and which env variables it reads.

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
- Each Elaia question is **one MCP tool** (28 of them, listed in section 6).
- Elaia calls a tool with `{ project, args }`. You answer `{ result }`.
- Your tool does not need to know Elaia. Only the plugin does.
- The plugin can be written in any language that has an MCP server library.

The contract lives in this repo:

| File                        | What it holds                                             |
| --------------------------- | --------------------------------------------------------- |
| `src/contract/protocol.ts`  | `CONTRACT = 2`, the 28 tool names, the input shape        |
| `src/contract/describe.ts`  | what `describe` must answer                               |
| `src/contract/results.ts`   | the answer shape of every tool, and which tools are long  |
| `src/shared/ticket.ts`      | the ticket shape, stages, next-step events, finished runs |
| `src/shared/tool.ts`        | setup items, findings, command results, trust items       |
| `src/contract/spellings.ts` | a helper for block rules (section 5)                      |

A TypeScript plugin can copy these files into its own `src/contract/` folder.
Elaia checks every answer against **its own** copy, so keep your copy in step with it.

## 2. The smallest plugin

This plugin works. It has no tickets, so every Elaia feature is quiet.
It is TypeScript with `@modelcontextprotocol/sdk` (1.x) and `zod`.

```ts
#!/usr/bin/env node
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
    blocked: { planning: [], creating: [], shared: [], pushing: [], otherTicket: [] },
    chatRules: '',
    newTicketRules: '',
    planFile: 'docs/mytool/{id}/plan.md',
  }),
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

If your language has no MCP library, this is what Elaia sends (one JSON object per line):

```json
{
  "jsonrpc": "2.0",
  "id": 7,
  "method": "tools/call",
  "params": {
    "name": "ticket",
    "arguments": { "project": "/Users/me/code/shop", "args": { "id": "2026-10-13-add-csv-export" } }
  }
}
```

And this is a good answer:

```json
{
  "jsonrpc": "2.0",
  "id": 7,
  "result": {
    "content": [{ "type": "text", "text": "{...the ticket...}" }],
    "structuredContent": {
      "result": { "id": "2026-10-13-add-csv-export", "stage": "building", "...": "..." }
    }
  }
}
```

## 3. How Elaia runs your plugin

### Registering it

The person adds it once, on their machine. Then every project can use it.

1. They add a project in Elaia. Elaia asks which workflow tool it uses.
2. They type the plugin's command in that project's **main chat**, for example `my-tool-plugin`
   or `node "/path/to/plugin.js" --flag`.
3. Elaia runs the handshake (below). If it works, Elaia saves the plugin on this machine and
   uses it for that project. The chat agent never sees that line.

They can also list it in VS Code User settings:

```json
"elaia.plugins": [
  { "id": "mytool", "command": "my-tool-plugin", "args": [], "env": { "MYTOOL_BIN": "/opt/mytool/bin/mytool" } }
]
```

An entry with the id of a saved plugin and no `command` only adds `env` to that plugin.

### The handshake

Elaia needs some answers at once, so it starts your plugin one time, **in a blocking way**:

1. It writes 4 lines to stdin: `initialize`, `notifications/initialized`, `tools/list` (id 2),
   and `tools/call` for `describe` (id 3, with `project: ""`).
2. It **closes stdin**.
3. It waits up to **15 seconds** for your process to **exit**, then reads the replies.

So:

- Your plugin **must exit when stdin closes**. A timer, a file watcher or an open socket that
  keeps the process alive makes the handshake fail.
- `describe` must not need a project. It gets `project: ""`.
- `tools/list` tells Elaia which tools you offer. You must offer `describe`.

After the handshake, Elaia keeps **one connection open** per plugin for all other calls.
If your plugin stops, Elaia starts it again on the next call.

### The process

- **stdout is only for MCP messages.** Print logs to stderr. Elaia ignores stderr.
- **Do not trust the working folder.** Use the `project` argument (an absolute path).
- **The environment** is VS Code's, plus the `env` the person set for your plugin.
  `PATH` inside VS Code is often shorter than in a terminal (no version managers).
  Let the person tell you where your tool is with an env variable, and say so in your README.
- **Time limits:** 150 seconds per call. These calls get 6 hours, because they can run checks,
  tests or an install: `next`, `start-work`, `install`, `run-setup-step`, `setup-findings`,
  `keep-finding`, `change-finding`, `close`, `cancel`.

## 4. Answers and errors

- **Input:** every tool gets `{ project: string, args: object }`. Section 6 lists each `args`.
- **Answer:** put it in `structuredContent` as `{ result: <answer> }`.
  (MCP needs `structuredContent` to be an object, so the answer is wrapped.)
  Without `structuredContent`, Elaia reads your text content as JSON and uses that as the answer.
- **Error:** return `isError: true` with a text content in plain words. Elaia shows those words
  to the person, so write them for a person: what went wrong, and what to do.
- **Shape check:** Elaia checks every answer with its own zod schema. A wrong shape is refused
  with the tool's name and the reason.
- **Command results:** tools that run something answer `{ code, stdout, stderr }`.
  `code: 0` means it worked. Any other code: Elaia shows `stderr` (or `stdout`) to the person.

## 5. `describe`: what the plugin says about itself

Called once, in the handshake. Paths are relative to a project.

| Field                 | What Elaia does with it                                                                                                                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                  | Your plugin's short id. Saved with each project that uses it.                                                                                                                                         |
| `name`                | Shown to the person: "This repo uses My tool".                                                                                                                                                        |
| `watch`               | `{ dir, files }`: the folder where your tool writes when a ticket moves, and a regex for the relative paths that count. Elaia watches it to refresh at once. `null`: Elaia refreshes on a timer only. |
| `worktreesDir`        | Where your ticket worktrees live. The main chat and epic chats may only read there.                                                                                                                   |
| `docsDir`             | Where your tool keeps its docs (specs, plans).                                                                                                                                                        |
| `lockedFiles`         | Files **no chat** may edit, because changing them could make your tool run anything (your config, say).                                                                                               |
| `lockedOutsideMain`   | Files ticket and epic chats may not edit. The main chat may, because setup writes them.                                                                                                               |
| `allowedTools`        | Claude permission rules for your tool's own commands that chats may run without asking, e.g. `Bash(mytool status:*)`.                                                                                 |
| `blocked.planning`    | Commands that start a worktree or a coder. Blocked in the main chat, in epic chats, and in a ticket chat that is still planning. Only Elaia's **Start** button does this.                             |
| `blocked.creating`    | Commands that make a ticket. Blocked in ticket and epic chats.                                                                                                                                        |
| `blocked.shared`      | Commands that act on every ticket. Blocked in ticket and epic chats.                                                                                                                                  |
| `blocked.pushing`     | Commands that push or open a pull request. Blocked everywhere, except in the turn the **Push** button starts.                                                                                         |
| `blocked.otherTicket` | Rules with `{id}`. In a ticket chat, Elaia fills `{id}` with every **other** ticket's id, so a chat keeps to its own ticket.                                                                          |
| `chatRules`           | Text added to every chat's system prompt: how the agent may use your tool.                                                                                                                            |
| `newTicketRules`      | Text for the main chat: how to make **one** ticket with your tool. (For many tickets, the main chat writes an epic and Elaia makes the tickets with `create`.)                                        |
| `planFile`            | Where the planning chat writes a ticket's plan, with `{id}`. Elaia shows **Start the coder** once this file exists.                                                                                   |

**Block rules** are Claude permission rules, matched as **text**. A person can write one command in
many ways: `mytool push`, `/usr/local/bin/mytool push`, `env X=1 mytool push`. Block every way.
`src/contract/spellings.ts` helps:

```ts
spellings(headsOf('mytool'), 'push *');
// Bash(mytool push *), Bash(*/mytool push *), Bash(env *mytool push *), Bash(xargs *mytool push *)
```

## 6. The tools

"Default" is what Elaia uses when you do not offer the tool. In the default, the feature is off.

### Tickets

| Tool          | `args`            | Answer                    | When Elaia calls it                                                                                            | Default               |
| ------------- | ----------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------- | --------------------- |
| `detect`      | —                 | `{ installed }`           | Adding a project: is your tool set up in this repo?                                                            | `{ installed: true }` |
| `tickets`     | —                 | `Ticket[]`                | Every refresh: the **open** tickets. A ticket that leaves this list counts as ended.                           | `[]`                  |
| `ticket`      | `{ id }`          | `Ticket \| null`          | One fresh ticket: for epics, and when a ticket left `tickets` (to learn closed or cancelled; `null` = closed). | `null`                |
| `create`      | `{ idea }`        | `{ id }`                  | Making each ticket of an epic. `idea` is the ticket title.                                                     | refused               |
| `start-work`  | `{ id }`          | command result            | **Start** button, step 1: make the worktree and register the plan.                                             | refused               |
| `start-build` | `{ id }`          | command result            | **Start** button, step 2: start the coder **in the background** and return.                                    | refused               |
| `next`        | `{ id }`          | `NextEvent[]`             | **Next step** button, and auto-advance: take the next step (review, QA, a fix). **Never push here.**           | `[]`                  |
| `runs`        | `{ ids, copied }` | `{ [id]: FinishedRun[] }` | Every refresh: background runs that ended, per ticket.                                                         | `{}`                  |
| `close`       | `{ id }`          | command result            | **Close ticket**: the work is merged; remove the worktree. Refuse with words if it is not safe.                | refused               |
| `cancel`      | `{ id }`          | command result            | Drop a ticket and its work.                                                                                    | refused               |
| `tokens`      | —                 | `TokenRow[]`              | The usage bar: tokens your background runs spent, per ticket.                                                  | `[]`                  |

### Chats

| Tool               | `args`                    | Answer         | When Elaia calls it                                                                                         | Default  |
| ------------------ | ------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------- | -------- |
| `plan-prompt`      | `{ ticket: TicketBrief }` | text           | A ticket's own chat starts: the prompt that plans it with the person (questions, spec, plan).               | `''`     |
| `ticket-rules`     | `{ place: TicketPlace }`  | text           | Every ticket-chat turn: which ticket and worktree this chat belongs to.                                     | `''`     |
| `push-prompt`      | `{ id }`                  | text           | **Push** button: the one turn that may run your `blocked.pushing` commands.                                 | `''`     |
| `base-branch`      | —                         | text           | Diffs: the branch a ticket is compared with.                                                                | `'main'` |
| `agent-command`    | —                         | text or `null` | Agents that are not Claude: your tool's default agent command.                                              | `null`   |
| `cannot-run-alone` | —                         | text or `null` | Before **Start**: why tickets cannot run on their own here yet, in words for the person. `null` = they can. | `null`   |

### Setup and trust

| Tool             | `args`         | Answer           | When Elaia calls it                                                                                                                                        | Default |
| ---------------- | -------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `setup-status`   | —              | `SetupItem[]`    | The setup card: one line per setup item, done or not.                                                                                                      | `[]`    |
| `install`        | `{ platform }` | command result   | Set your tool up in this repo. `platform` is the person's agent platform, e.g. `claude`.                                                                   | refused |
| `setup-steps`    | `{ missing }`  | `SetupStep[]`    | The missing items (keys) your tool can do with **no agent**.                                                                                               | `[]`    |
| `run-setup-step` | `{ key }`      | command result   | Do one of those steps.                                                                                                                                     | refused |
| `setup-findings` | —              | `SetupFinding[]` | Things setup found for the person to **Keep** or **Change** (one card each).                                                                               | `[]`    |
| `keep-finding`   | `{ key }`      | command result   | The person pressed Keep.                                                                                                                                   | refused |
| `change-finding` | `{ key }`      | text             | The person pressed Change: what the main chat agent is asked to do.                                                                                        | `''`    |
| `setup-files`    | —              | `string[]`       | Files setup wrote that git does not have yet. Tickets only see committed files, so Elaia offers to commit them.                                            | `[]`    |
| `setup-prompt`   | `{ missing }`  | text             | What the main chat agent is asked, to finish the missing setup items.                                                                                      | `''`    |
| `trust-items`    | —              | `Runnable[]`     | The **Trust** card: what this repo can make run through your tool (`{ file, what, run }`). Elaia trusts a hash of **all** items, so any change asks again. | `[]`    |

## 7. The ticket

One shape for every tool (`src/shared/ticket.ts`). Map your tool's states onto it.

```
new ─► planning ─► planned ─► building ─► checking ─► reviewing ─► testing ─► ready ─► pushed ─► closed
                                                                                          └──► cancelled (any time)
```

| Field                         | Meaning                                                                                                                                                                           |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                          | Safe name: letters, digits, `.`, `_`, `-`; starts with a letter or digit; no `..`; at most 200 characters. It goes into paths and commands.                                       |
| `title`, `created`            | Text or `null`.                                                                                                                                                                   |
| `stage`                       | One of the stages above. Use the closest one.                                                                                                                                     |
| `summary`                     | Your tool's own one line about the ticket. Shown as "Now: …" and in tooltips. Name extra steps of your tool here ("checking the docs").                                           |
| `working`                     | `true` while a background run is on. Elaia shows "Working" and no buttons.                                                                                                        |
| `waitsForYou`                 | Why your tool stopped and needs the person, in plain words. `null` when it does not.                                                                                              |
| `personSteps`                 | Commands **only a person** may run (your tool refuses agents). Each `{ label, command }` becomes a button that opens a terminal with the command typed. The person presses Enter. |
| `builder`                     | `idle`, `running`, `stalled`, `done` or `failed`.                                                                                                                                 |
| `commits`                     | One line per commit the coder made.                                                                                                                                               |
| `checks`                      | `passed`, `failed` or `null` (not run).                                                                                                                                           |
| `review`                      | `{ state: none \| running \| clean \| blocking, findings: string[] }`.                                                                                                            |
| `criteria`                    | Acceptance criteria `{ id, text }`, if your tool has them.                                                                                                                        |
| `qa`                          | `{ state: none \| running \| passed \| failed, results: { id, result: pass \| fail \| cannot, evidence }[] }`.                                                                    |
| `started`                     | `true` once `start-work` made the worktree. Before that, the ticket is still being planned.                                                                                       |
| `specPath`, `planPath`        | Relative paths, or `null`. **Start the coder** shows only when `specPath` is set and the plan file exists.                                                                        |
| `worktree`, `branch`, `prUrl` | Or `null`. With `prUrl`, the bar says "merge it on GitHub, then close".                                                                                                           |

**Who decides `ready`:** your plugin. Elaia shows **Push it** on `ready`, and its text says the
review is clean and QA is done. So set `ready` only when **all** of your tool's checks passed **on
the current code**. If new commits came after the last check, the ticket is not `ready`.

### The bar at the bottom of a ticket chat

Elaia picks it from the ticket, in this order:

1. `closed` or `cancelled` → no bar.
2. `working` → "Working: <summary>", no buttons.
3. `waitsForYou` → "Waits for you: …", one button per `personSteps` item, plus **Next step**.
4. `ready` → **Push it**.
5. `pushed` → **Close ticket** (with `prUrl`), or **Merge it** + **Close ticket**.
6. not `started` → **Start the coder** once the plan is written. Before that: "Planning".
7. anything else → "Now: <summary>" + **Next step**.

**Rule for your texts:** the person must always know what to do next. In `chatRules`, `plan-prompt`
and `ticket-rules`, never tell the person to type a command that your `blocked` rules block.
Point to a button, or put the command in `personSteps`.

### Next-step events

`next` answers a list of what your tool did:

```ts
{ kind: 'started', what: 'review' | 'qa' | 'fix', reason?: string } // a background run began
{ kind: 'waits', reason: string }   // nothing to do until the person acts
{ kind: 'error', reason: string }   // the step failed
{ kind: 'other', text: string }     // anything else, shown as is
```

### Finished runs

`runs` answers, per ticket id, the background runs that **ended**:

```ts
{ role: 'build' | 'review' | 'qa', key: 'build-1700000000000', startedAt: '1700000000000',
  log: '/absolute/path/to/its/log', exitCode: 0, lastWords: 'All tests pass.' }
```

- `key` must be unique per run and never change.
- `log` must be an absolute path to a file that exists. Elaia copies it.
- `copied` lists the keys Elaia already has. You may leave those runs out.

## 8. A ticket's life in Elaia

```
 main chat ──(your tool's create command, from newTicketRules)──► ticket appears in `tickets`
     │
     ▼
 ticket chat ── plan-prompt ──► person + agent write spec + plan (planFile)
     │
     ▼  [Start the coder]
 cannot-run-alone → start-work → start-build   (coder runs in the background)
     │
     ▼  refresh: tickets + runs                 (working, summary, commits…)
     │
     ▼  [Next step] / auto-advance
 next → review / QA / fix runs …               (until your tool says ready)
     │
     ▼  [Push it]
 push-prompt turn → stage pushed, prUrl
     │
     ▼  [Close ticket]
 close → stage closed
```

## 9. Test it

1. **Handshake by hand.** This must print replies with ids 2 and 3, then **exit** by itself:

   ```sh
   printf '%s\n' \
     '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}' \
     '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
     '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}' \
     '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"describe","arguments":{"project":"","args":{}}}}' \
     | my-tool-plugin
   ```

2. **Shapes.** Check your answers against Elaia's schemas in your tests: parse each answer with
   `RESULTS[tool]` from `src/contract/results.ts`.
3. **A real repo.** Call `tickets` with a real project path and check the stages look right.
4. **In Elaia.** Add a project, type your plugin command in its main chat, and walk one ticket
   through section 8.

`test/fixtures/fake-mcp-plugin.mjs` is a complete plugin that answers every tool. Read it as an
example.

## 10. Checklist

- [ ] `describe` works with `project: ""`, and the process exits when stdin closes.
- [ ] Nothing but MCP messages on stdout.
- [ ] Every answer is `structuredContent: { result }` and passes Elaia's schema.
- [ ] Errors are `isError: true` with words a person can act on.
- [ ] Ticket ids are safe names. Paths in `describe` are relative.
- [ ] `ready` only when all checks passed on the current code.
- [ ] `next` never pushes. `start-build` returns at once.
- [ ] Every way to spell a blocked command is blocked.
- [ ] No text tells the person to type a blocked command.
- [ ] The README says how to install the plugin and which env variables it reads.

# Changelog

## Unreleased

- The Marketplace description says what Elaia does on its own: one organized place for your
  agent chats and tickets; your workflow tool decides how each ticket goes.
- The README starts with how to begin, not how to build Elaia from source, and says why Elaia:
  many chats in one place, one clear way for every ticket, and room for your own chats and tools.
- Hover text shows: VS Code's panels show no browser hover text, so Elaia draws its own box, in
  VS Code's hover colours, for every button and icon that has one.
- A new project says how to use any other workflow tool: tell the chat `build an Elaia plugin for
<your tool>`, add the one settings line it gives you, and every project can use that tool. It
  shows when no tool is found, and when a project is not set up yet.
- Every button under the box says on hover what it does: the agents count (even at 0), the
  model and effort, and Clear while the agent works (it says why it waits).
- Each chat keeps its own unsent words and photos. Another chat's box no longer shows them, and
  they are back when you return. 🎤 words that come after you moved on wait in their own chat.
- ✎ next to a chat from + renames it: you edit only its name, and "Chat:" stays. Enter saves,
  Esc keeps the old name. The name stays after a Clear; the agent never sees it.
- The Marketplace page no longer shows the Develop part.
- The tree, branch, sprig and bubble icons on the page show again (they were broken links), olive
  green and bigger, so they show
  on light and dark pages. The panel still paints them in your theme's text colour.
- An answer that comes in a new turn, after a helper finished, is its own message with its own
  name and time, never glued to the answer before it.
- Chats get your claude.ai connectors (Google Drive, Gmail and the like), as Claude itself does.
  They join from a chat's second message: the first one starts before they connect.
- **Show the plan map** now draws how the feature works for you (your action to what you see),
  with a real example and the steps in plain words, instead of a map of files.
- 🎤 next to Send (macOS): press, talk, press again, and your words go into the box. Free and
  local (Whisper), in any language; the recording is deleted once it is words.
- A planned ticket has **Show the plan map** next to **Open the plan**: one turn in its chat
  draws the plan as a picture (tasks in order, their files, how they connect). It works for every
  workflow tool, and changes nothing.
- Say "build an Elaia plugin for X" in the project chat, and that is all. The chat knows what an
  Elaia plugin is, reads the guide that ships with Elaia (`elaia plugin-guide`), never changes
  the tool, builds every part the tool has data for, and ends with the settings entry to add.
- Commit, No commit, Commit all now and Clear say on hover what they do.
- A plugin can say its coder runs in the ticket's chat (`coder: in-chat` in `describe`), for a
  tool whose skills start their coder there. Elaia then keeps that chat as it is
  while the coder works: no read-only lock and no fresh `claude`, so the coder is never stopped.
- A project with no workflow tool now also says how to get a plugin for your own tool: ask the
  chat to build one, from the guide it links.
- Which real ticket each epic ticket became, and its state, is kept in Elaia's own store, as
  approvals are. A chat that rewrites `epic.json` without them no longer makes a second ticket for
  the same work: Elaia writes them back into the file. An open ticket whose key left the plan stops
  new starts in that epic, and the epic chat says why once.
- A ticket an epic cannot make is said once in the epic chat, not again on every refresh.
- A chat's `claude` is never closed while it works. Claude says itself when it works and when it
  is idle, so its own turn after a background helper, or a job still running, keeps it open. The
  10-minute close and the 5-chat limit count only idle time.
- If a chat's `claude` dies while it works, Elaia starts it again once in its session, and it goes
  on with the cut turn. The chat says so, and says it when it could not go on: never a silent stop.
- Debug mode (⚙ Settings, `elaia.debugMode`): each chat's full log in the repo's `.elaia/debug/`,
  with the agent's lines, its thinking in short, and Elaia's own steps. Logs older than 14 days
  are deleted.
- A Settings page under each project (⚙ Settings): every setting the workflow tool lists, each
  with Save. Commands show a warning: they run on your Mac.
- A chat can ask to change a setting (`elaia setting <name> <value>`) or add a rule
  (`elaia rule <text>`). You decide on a card: nothing changes without your click.
- Every chat agent runs inside a lock: the macOS sandbox, or bubblewrap on Linux (and on Windows,
  through WSL2). It cannot change your settings, the tool's rules, Elaia's own files and code, VS
  Code's settings, or Claude's and Copilot's settings. On a system without a lock, no agent starts.
- A ticket whose agents learned rules closes with Close, keep the rules or Close, drop the rules.
- While a coder works, its ticket's chat can run reading commands again (`git log`, `ls`): the lock
  blocks writes in the project, on Claude and on Copilot. A hook that rewrites commands no longer
  blocks every command.
- Elaia is a beta. The Marketplace shows it as a Preview, and `npm run package` builds a
  pre-release.
- Chats can run on GitHub Copilot: set `elaia.chatAgent` to `copilot`. Elaia talks to it through
  ACP (`copilot --acp`), with the same rules: no edits while a coder works, and the same blocked
  commands.
- A workflow tool connects through a plugin: an MCP server you list in `elaia.plugins`.
  `elaia.defaultWorkflow` names the one tried last. How to build one: `docs/build-a-plugin.md`.
- Buttons moved from chat cards to the top of the right column. They show only when they fit, and
  never while the chat answers or a coder works.
- Each chat keeps one open `claude`, so words you type go into the running turn.
- `Build` makes the worktree, then the coder, review and tests run in the background. While a coder
  works, its ticket's chat only reads.
- `+ New chat` above the projects opens a chat with no ticket.
- Only one VS Code window runs Elaia. Others wait, and take over when it closes.
- `Close ticket` saves the chat in the repo's `.elaia/chats/`, then deletes Elaia's own copies for
  that ticket.
- VS Code shows a notification when a ticket is ready. When the tool stops for you, the ticket's
  chat says why.
- The sidebar shows your plan's limits, as the agent last reported them.
- The bar under the box picks the model, the effort, and if this chat's agent may commit.
- Elaia adds a git hook to each project that removes AI co-author lines from commits.
- Removed: Ask mode and the Allow button, the setup wizard, the Trust card, plugins typed in a chat,
  the next-step bar, `elaia tell` and Inspect.

## 0.1.0

First public release.

- Every project in one place: add a repo, and Elaia sets its workflow tool up, step by step.
- A main chat per project: it plans one ticket, or writes an epic for bigger work.
- Epics with their own chat: it cuts the work into tickets, and their questions and approvals show up there.
- Every ticket gets its own git worktree, its own coder and its own chat.
- Buttons for each next step: answer, approve the plan, start the coder, push, merge, close.
- QA per acceptance criterion; tool calls and run reports sit behind Show details.
- Dots on the tree for anything new, and token counts for the tool's runs and the chat.
- The `elaia` command, so agents can search past specs, plans and chats.

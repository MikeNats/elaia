# Changelog

## Unreleased

- **Any workflow tool, through a plugin.** A plugin is an MCP server; each of Elaia's calls is
  one of its tools. Elaia lists them once and turns off what a plugin does not offer.
- **Give Elaia a plugin in the chat:** add a project and type the plugin's command in its main
  chat. Elaia saves it on this machine. Elaia ships no plugin and names no tool.
- **Push it waits for QA:** a ticket is ready only when the review is clean and QA is done.
- **A next-step bar** at the bottom of every ticket chat, with the button for what you do
  next. Steps only a person may do open a terminal with the command typed.
- Ticket chats know the ticket's live state: `?` gets the real answer and "Your next step".
- **`elaia tell`:** the main chat or an epic chat passes your words to the chats you name.
- The epic chat no longer gets a copy of every ticket question.
- Plain words everywhere: typed `push`, `close` or `next` press that button.
- Settings: `elaia.plugins` replaces `elaia.workflow` and the tool path setting.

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

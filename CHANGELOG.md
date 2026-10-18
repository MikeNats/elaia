# Changelog

## Unreleased

- **Any workflow tool, through a plugin.** A plugin is a command that reads one JSON request
  and prints one JSON answer. glafka is the built-in plugin; add your own in `elaia.plugins`.
- **Pick the tool when you add a project:** Elaia says which tool the repo uses, or asks.
  None is a choice too.
- **Push it waits for QA:** a ticket is ready only when the review is clean and QA is done.
- Plain words everywhere: typed `push`, `close` or `next` press that button.
- **A next-step bar** at the bottom of every ticket chat, with the button for what you do
  next. Steps only a person may do open a terminal with the command typed.
- Ticket chats know the ticket's live state: `?` gets the real answer and "Your next step".
- **`elaia tell`:** the main chat or an epic chat passes your words to the chats you name.
- The epic chat no longer gets a copy of every ticket question.
- Settings: `elaia.plugins` replaces `elaia.workflow` and `elaia.glafkaPath`. To point the
  glafka plugin at your glafka: `{ "id": "glafka", "env": { "GLAFKA_BIN": "/path" } }`.

## 0.1.0

First public release.

- Every project in one place: add a repo, and Elaia sets glafka up in it, step by step.
- A main chat per project: it plans one ticket, or writes an epic for bigger work.
- Epics with their own chat: it cuts the work into tickets, and their questions and approvals show up there.
- Every ticket gets its own git worktree, its own coder and its own chat.
- Buttons for each next step: answer, approve the plan, start the coder, push, merge, close.
- QA per acceptance criterion; tool calls and run reports sit behind Show details.
- Dots on the tree for anything new, and token counts for glafka's runs and the chat.
- The `elaia` command, so agents can search past specs, plans and chats.

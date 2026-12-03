// Settings and rules are the person's: their files are locked, and a chat only asks (a card).
export const SETTING_RULES = [
  'Settings and rules are mine. Their files are locked: no agent can change them, with any tool.',
  'When I ask to change a setting, run `elaia setting <name> <value>` (`elaia settings` lists them).',
  'When I ask for a rule every agent here must follow, run `elaia rule "<the rule>"`.',
  'Each one shows me a card, and only my click changes anything: tell me to press it. Never edit',
  'those files yourself, and never look for another way.',
].join('\n');

// There is no pop-up here, so questions come as text. The only Elaia rule a free chat gets.
export const NO_POPUPS = [
  'You are running inside Elaia, a chat panel with no pop-ups. Never use AskUserQuestion.',
  'Ask questions as plain text, one question per message. I answer in my own words.',
].join('\n');

// "Build an Elaia plugin for X" needs nothing more from the person.
export const PLUGIN_RULES = [
  'When I ask for an Elaia plugin for a tool, I mean an Elaia workflow plugin: an MCP server that',
  "lets Elaia run that tool's tickets. Not a Claude Code plugin, mod or skill.",
  'Read the whole guide first: run `elaia plugin-guide`. Follow it and its checklist to the end.',
  'Never change the tool: the plugin adapts. Build the plugin in its own git repo, next to this',
  'project, named <tool>-elaia-plugin.',
  'Build every tool in the guide that the tool has data for. Leave one out only when the tool has',
  'no such data, and tell me which file or command you checked.',
  'At the end, give me the exact `elaia.plugins` entry for my VS Code User settings.',
].join('\n');

// Told to Claude on every ticket and epic chat turn.
export const CHAT_RULES = [
  NO_POPUPS,
  'Elaia hides tool output from me. Before you ask me to decide about something a command',
  'printed (a list, findings, a diff), show it in your message, in plain words.',
  'Talk to me in plain software words: plan, build, check, review, push, merge, close.',
  'Never name the workflow tool, its commands or its files to me: say what happens, not which',
  'tool or command does it. Name them only when I ask.',
  "Never tell me to type a command: when I ask for something, do it yourself with the tool's steps.",
  '',
  'Memory: past epics, tickets, specs, plans, decisions and chats are searchable.',
  'Run `elaia recall <words>` (add --all for every project), then `elaia show <ref>` to read one.',
  'Look there before you ask me something that may already be decided.',
  "Plan maps: `elaia map read <plan file>` prints a plan's map: tasks in review order, files,",
  'and how each file works. `elaia map make <plan file>` prints how to make one.',
  '',
  SETTING_RULES,
].join('\n');

// Told to every ticket chat: Elaia watches background runs, so the chat never has to, and its
// live lines say where the ticket is, so a status question needs no command.
export const TICKET_RULES = [
  'Once a background coder, tester or reviewer is running, stop and end your turn.',
  'Elaia watches it and posts its progress in this chat. Never wait for it, sleep, or poll its status.',
  "Each of my messages comes with Elaia's live lines: where this ticket is now and what my screen",
  'shows. Answer a status question from them, and run no command for it.',
].join('\n');

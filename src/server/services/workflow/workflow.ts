import type { FinishedRun, Setting, Ticket, TokenRow } from '@/shared';
import type { ChatTools, CommandResult, TicketBrief, TicketPlace } from './pluginShapes';

// What Elaia needs from a workflow tool. Each tool plugs in by answering the same questions.
// Elaia's core never names a tool.
export interface Workflow {
  id: string;
  name: string;
  // Set when this tool cannot be used now (its plugin is missing or will not start): why.
  problem?: string;
  // Whether it is set up in this project.
  isInstalled(project: string): Promise<boolean>;
  // The folder to watch for ticket changes, or null when the tool names none.
  stateDir(project: string): string | null;
  isTicketChange(relativePath: string): boolean;
  // Commands its skills run, so a chat may run them without asking.
  allowedTools: string[];
  docsDir(project: string): string;
  baseRef(project: string): Promise<string>;
  // The tool's own steps, in order, with plain labels. Empty: the tool gives none.
  stages: { id: string; label: string }[];
  // Tickets.
  tickets(project: string): Promise<Ticket[]>;
  ticket(project: string, id: string): Promise<Ticket | null>;
  tokens(project: string): Promise<TokenRow[]>;
  create(project: string, idea: string): Promise<string>;
  // Where the planning chat writes a ticket's plan, relative to the project.
  planFile(id: string): string;
  // The coder runs in the ticket's chat, so that chat is never locked or restarted while it works.
  coderInChat: boolean;
  // A planned ticket gets its worktree; then its chat starts the build.
  startWork(project: string, id: string): Promise<CommandResult>;
  // Close a ticket: its worktree goes; the tool may refuse and say why. `keep`: what happens to
  // the rules its agents learned, as you chose on the buttons.
  close(project: string, id: string, keep?: KeepRules): Promise<CommandResult>;
  // Drop a ticket without its work.
  cancel(project: string, id: string): Promise<CommandResult>;
  // Background runs that ended, for several tickets in one ask, by ticket id.
  finishedRuns(project: string, ids: string[]): Promise<Record<string, FinishedRun[]>>;
  // What a ticket's coder said and did after place `since`: plain lines, and the next place.
  liveLines(project: string, id: string, since: number): Promise<{ lines: string[]; next: number }>;
  // Why tickets cannot run on their own here yet, in words for you; null when they can.
  cannotRunAlone(project: string): Promise<string | null>;
  // Told to every chat: how to run the tool's own commands, if the agent may.
  chatRules: string;
  // A ticket's own chat plans it with you: questions, spec, plan. Then a Build button.
  planPrompt(project: string, ticket: TicketBrief): Promise<string>;
  // A ticket chat: which ticket and worktree it belongs to, and that it keeps to them.
  ticketRules(project: string, ticket: TicketPlace): Promise<string>;
  pushPrompt(project: string, id: string): Promise<string>;
  // The Build turn's words: the chat starts the tool's build step, which runs outside the chat.
  buildPrompt(project: string, id: string): Promise<string>;
  // How the tool wants this project's chats to write. Empty: no wish.
  chatStyle(project: string): Promise<string>;
  // The servers, hooks and rules a ticket chat in `folder` starts with. Null: none.
  chatTools(project: string, folder: string): Promise<ChatTools | null>;
  // True: tickets and epics ask no questions and wait for no approval. They build by themselves.
  onTheLoop(project: string): Promise<boolean>;
  // The model chats use when you have not picked one. Empty: the agent picks.
  chatModel(project: string): Promise<string>;
  // The model the push turn ("Create the PR") uses when you have not picked one. Empty: the agent picks.
  pushModel(project: string): Promise<string>;
  // Every setting a person may change here. Empty: the tool lists none.
  settings(project: string): Promise<Setting[]>;
  // Only a person's click calls this. The tool checks the value and may refuse.
  setSetting(project: string, key: string, value: string): Promise<CommandResult>;
  // Paths no agent may write here (settings, rules), as full paths. Empty: none.
  locked(project: string): Promise<string[]>;
  // Only a person's click calls this: one rule every agent in the project follows.
  addRule(project: string, text: string): Promise<CommandResult>;
}

// Keep all the rules a ticket's agents learned, or none.
export type KeepRules = 'all' | 'none';

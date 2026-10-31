import type {
  CommandResult,
  FinishedRun,
  RuleToKeep,
  RulesChoice,
  Runnable,
  SetupReply,
  Ticket,
  TicketBrief,
  TicketPlace,
  TokenRow,
} from '@/shared';

export type { CommandResult, SetupReply, SetupStep, TicketBrief, TicketPlace } from '@/shared';

// What a setup call sends: your answers so far by step id, whether you already said yes to
// setting up (go), and the agent platform. The tool keeps no memory of its own.
export interface SetupAsk {
  answers: Record<string, string>;
  go: boolean;
  platform: string;
}

// Your answer to the tool's question about a ticket.
export interface ToolPick {
  id: string;
  ask: string;
  choice: string;
}

// What Elaia needs from a workflow tool. Each tool plugs in by answering the same questions.
// Elaia's core never names a tool.
export interface Workflow {
  id: string;
  name: string;
  // Set when this tool cannot be used now (its plugin is missing or will not start): why.
  problem?: string;
  // Where it lives in a project.
  isInstalled(project: string): Promise<boolean>;
  // The folder to watch for ticket changes, or null when the tool names none.
  stateDir(project: string): string | null;
  isTicketChange(relativePath: string): boolean;
  worktreesDir: string;
  // Commands its skills run, so a chat may run them without asking.
  allowedTools: string[];
  // Commands the main chat and epic chats may never run: a worktree and a coder start only
  // from Elaia's Build button.
  plannerDenied: string[];
  // Commands that make a ticket. Epic chats and ticket chats may not: Elaia makes an epic's
  // tickets, and a ticket chat keeps to its own ticket.
  createDenied: string[];
  // Commands that act on every ticket, or write files locked outside the main chat.
  sharedDenied: string[];
  // A ticket chat may run no step of these other tickets.
  otherTicketsDenied(ids: string[]): string[];
  // Commands only the Push button may run: they push and open a PR.
  pushOnly: string[];
  // Commands only the Build turn may run: they move a ticket on.
  buildOnly: string[];
  // Commands no chat may run: they close or cancel a ticket. The Close and Cancel buttons do,
  // through the plugin.
  closeDenied: string[];
  // Files no chat may edit, relative to the project: changing them could make the tool run anything.
  lockedFiles: string[];
  // Also locked in ticket and epic chats. The main chat keeps them: setup there writes them.
  lockedOutsideMain: string[];
  docsDir(project: string): string;
  baseRef(project: string): Promise<string>;
  // The tool's own default agent command, for agents that are not Claude.
  agentCommand(project: string): Promise<string | null>;
  // What this repo can make run through the tool, for the Trust card.
  trustItems(project: string): Promise<Runnable[]>;
  // Setting a project up: the tool leads. What comes next, and your answer to a setup card.
  setupNext(project: string, ask: SetupAsk): Promise<SetupReply>;
  setupAnswer(project: string, ask: SetupAsk & { id: string; choice: string }): Promise<SetupReply>;
  // The tool's own steps, in order, with plain labels. Empty: the tool gives none.
  stages: { id: string; label: string }[];
  // Your pick on the tool's question: lines to show, and a prompt for one agent turn (or null).
  answer(project: string, pick: ToolPick): Promise<{ said: string[]; prompt: string | null }>;
  // Tickets.
  tickets(project: string): Promise<Ticket[]>;
  ticket(project: string, id: string): Promise<Ticket | null>;
  tokens(project: string): Promise<TokenRow[]>;
  create(project: string, idea: string): Promise<string>;
  // Where the planning chat writes a ticket's plan, relative to the project.
  planFile(id: string): string;
  // A planned ticket gets its worktree; then its chat builds it.
  startWork(project: string, id: string): Promise<CommandResult>;
  // The rules the tool learned in this ticket that wait for your Keep or Drop.
  rulesToKeep(project: string, id: string): Promise<RuleToKeep[]>;
  // Close a ticket: its worktree goes; the tool may refuse and say why. `rules`: your Keep or
  // Drop for each rule the rules card showed.
  close(project: string, id: string, rules?: RulesChoice): Promise<CommandResult>;
  // Drop a ticket without its work.
  cancel(project: string, id: string): Promise<CommandResult>;
  // Background runs that ended, for several tickets in one ask, by ticket id.
  // `copied`: the keys of runs Elaia already has, so their logs are not read again.
  finishedRuns(
    project: string,
    ids: string[],
    copied: string[],
  ): Promise<Record<string, FinishedRun[]>>;
  // Why tickets cannot run on their own here yet, in words for you; null when they can.
  cannotRunAlone(project: string): Promise<string | null>;
  // Told to every chat: how to run the tool's own commands, if the agent may.
  chatRules: string;
  // The main chat: how to tell one ticket from an epic. It plans neither itself.
  newTicketRules: string;
  // A ticket's own chat plans it with you: questions, spec, plan. Then a Build button.
  planPrompt(project: string, ticket: TicketBrief): Promise<string>;
  // A ticket chat: which ticket and worktree it belongs to, and that it keeps to them.
  ticketRules(project: string, ticket: TicketPlace): Promise<string>;
  pushPrompt(project: string, id: string): Promise<string>;
  // The Build turn's words: the chat runs the tool's build step and waits for its end.
  buildPrompt(project: string, id: string): Promise<string>;
}

import type {
  CommandResult,
  FinishedRun,
  NextEvent,
  Runnable,
  SetupFinding,
  SetupItem,
  Ticket,
  TicketBrief,
  TicketPlace,
  TokenRow,
} from '@/shared';

export type { CommandResult, SetupFinding, SetupItem, TicketBrief, TicketPlace } from '@/shared';

// A setup step the tool does itself, with no agent. `label` is said before, `done` after.
export interface SetupRun {
  label: string;
  done: string;
  run(): Promise<CommandResult>;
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
  // from Elaia's Start button.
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
  // Setting a project up.
  setupStatus(project: string): Promise<SetupItem[]>;
  install(project: string, platform: string): Promise<CommandResult>;
  // What the tool does with no agent, for the steps still missing.
  autoSetup(project: string, missing: string[]): Promise<SetupRun[]>;
  setupFindings(project: string): Promise<SetupFinding[]>;
  keepFinding(project: string, key: string): Promise<CommandResult>;
  // Change: what the main chat is asked instead.
  changeFinding(project: string, key: string): Promise<string>;
  // Files setup wrote that git does not have yet: tickets only see committed files.
  setupFiles(project: string): Promise<string[]>;
  setupPrompt(project: string, missing: string[]): Promise<string>;
  // Tickets.
  tickets(project: string): Promise<Ticket[]>;
  ticket(project: string, id: string): Promise<Ticket | null>;
  tokens(project: string): Promise<TokenRow[]>;
  create(project: string, idea: string): Promise<string>;
  advance(project: string, id: string): Promise<NextEvent[]>;
  // Where the planning chat writes a ticket's plan, relative to the project.
  planFile(id: string): string;
  // A planned ticket gets its worktree, then its coder, running in the background.
  startWork(project: string, id: string): Promise<CommandResult>;
  startCoder(project: string, id: string): Promise<CommandResult>;
  // Close a ticket: its worktree goes; the tool may refuse and say why.
  close(project: string, id: string): Promise<CommandResult>;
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
  // A ticket's own chat plans it with you: questions, spec, plan. Then a Start button.
  planPrompt(project: string, ticket: TicketBrief): Promise<string>;
  // A ticket chat: which ticket and worktree it belongs to, and that it keeps to them.
  ticketRules(project: string, ticket: TicketPlace): Promise<string>;
  pushPrompt(project: string, id: string): Promise<string>;
}

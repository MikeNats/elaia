import type {
  CommandResult,
  FinishedRun,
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
  // Commands its skills run, so a chat may run them without asking.
  allowedTools: string[];
  docsDir(project: string): string;
  baseRef(project: string): Promise<string>;
  // The tool's own default agent command, for agents that are not Claude.
  agentCommand(project: string): Promise<string | null>;
  // Setting a project up: the tool leads. What comes next, and your answer to a setup card.
  setupNext(project: string, ask: SetupAsk): Promise<SetupReply>;
  setupAnswer(project: string, ask: SetupAsk & { id: string; choice: string }): Promise<SetupReply>;
  // The tool's own steps, in order, with plain labels. Empty: the tool gives none.
  stages: { id: string; label: string }[];
  // Tickets.
  tickets(project: string): Promise<Ticket[]>;
  ticket(project: string, id: string): Promise<Ticket | null>;
  tokens(project: string): Promise<TokenRow[]>;
  create(project: string, idea: string): Promise<string>;
  // Where the planning chat writes a ticket's plan, relative to the project.
  planFile(id: string): string;
  // A planned ticket gets its worktree; then its chat builds it.
  startWork(project: string, id: string): Promise<CommandResult>;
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
  // What a ticket's coder said and did after place `since`: plain lines, and the next place.
  liveLines(project: string, id: string, since: number): Promise<{ lines: string[]; next: number }>;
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

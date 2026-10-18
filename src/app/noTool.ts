import type { CommandResult } from '@/shared';
import type { Workflow } from '@/workflow';

export const NO_TOOL = 'none';
const NOT_HERE = 'No workflow tool is picked for this project, so it has no tickets.';
const refused = async (): Promise<CommandResult> => ({ code: 1, stdout: '', stderr: NOT_HERE });
const nothing = async () => [];
const empty = async () => '';

// A project with no workflow tool (you picked None, or Elaia waits for your pick): no tickets,
// no setup, nothing of a tool's to run or to block. Its chat still works.
export const noTool: Workflow = {
  id: NO_TOOL,
  name: 'no workflow tool',
  isInstalled: async () => false,
  stateDir: () => null,
  isTicketChange: () => false,
  worktreesDir: '',
  allowedTools: [],
  plannerDenied: [],
  createDenied: [],
  sharedDenied: [],
  otherTicketsDenied: () => [],
  pushOnly: [],
  lockedFiles: [],
  lockedOutsideMain: [],
  docsDir: (project) => `${project}/docs`,
  baseRef: async () => 'main',
  agentCommand: async () => null,
  trustItems: nothing,
  setupStatus: nothing,
  install: refused,
  autoSetup: nothing,
  setupFindings: nothing,
  keepFinding: refused,
  changeFinding: empty,
  setupFiles: nothing,
  setupPrompt: empty,
  tickets: nothing,
  ticket: async () => null,
  tokens: nothing,
  create: async () => Promise.reject(new Error(NOT_HERE)),
  advance: nothing,
  planFile: () => '',
  startWork: refused,
  startCoder: refused,
  close: refused,
  cancel: refused,
  finishedRuns: async () => ({}),
  cannotRunAlone: async () => NOT_HERE,
  chatRules: '',
  newTicketRules: `${NOT_HERE} Help with the code itself; do not plan tickets.`,
  planPrompt: empty,
  ticketRules: empty,
  pushPrompt: empty,
};

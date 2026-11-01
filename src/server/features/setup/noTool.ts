import type { CommandResult } from '@/shared';
import type { Workflow } from '@/server/services/tools';

export const NO_TOOL = 'none';
const NOT_HERE = 'This project has no workflow tool, so it has no tickets.';
const refused = async (): Promise<CommandResult> => ({ code: 1, stdout: '', stderr: NOT_HERE });
const nothing = async () => [];
const empty = async () => '';

// A project with no workflow tool (none found, or an old pick of None): no tickets, nothing of a
// tool's to run. Its chat still works.
export const noTool: Workflow = {
  id: NO_TOOL,
  name: 'no workflow tool',
  isInstalled: async () => false,
  stateDir: () => null,
  isTicketChange: () => false,
  allowedTools: [],
  docsDir: (project) => `${project}/docs`,
  baseRef: async () => 'main',
  tickets: nothing,
  ticket: async () => null,
  tokens: nothing,
  create: async () => Promise.reject(new Error(NOT_HERE)),
  planFile: () => '',
  startWork: refused,
  close: refused,
  cancel: refused,
  finishedRuns: async () => ({}),
  liveLines: async () => ({ lines: [], next: 0 }),
  cannotRunAlone: async () => NOT_HERE,
  chatRules: '',
  newTicketRules: `${NOT_HERE} Help with the code itself; do not plan tickets.`,
  planPrompt: empty,
  ticketRules: empty,
  pushPrompt: empty,
  buildPrompt: empty,
  stages: [],
};

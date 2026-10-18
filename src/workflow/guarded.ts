import type { SetupRun, Workflow } from './types';

export const NOT_TRUSTED_TOOL =
  'Elaia did not run the workflow tool: this repo is not trusted yet. Press Trust in the main chat.';

// A tool command refused because you have not trusted the repo yet.
export class NotTrustedError extends Error {
  constructor() {
    super(NOT_TRUSTED_TOOL);
    this.name = 'NotTrustedError';
  }
}

type Method = {
  [K in keyof Workflow]-?: Workflow[K] extends (...args: never[]) => unknown ? K : never;
}[keyof Workflow];

// What each method can do. reads: files and status only. runs: it can make the repo's own
// commands run (agents, checks, setup, the dev server). steps: it returns steps that run.
// A new method must be sorted here, or TypeScript fails.
const KIND: Record<Method, 'reads' | 'runs' | 'steps'> = {
  isInstalled: 'reads',
  stateDir: 'reads',
  isTicketChange: 'reads',
  otherTicketsDenied: 'reads',
  docsDir: 'reads',
  baseRef: 'reads',
  agentCommand: 'reads',
  trustItems: 'reads',
  setupStatus: 'reads',
  setupFiles: 'reads',
  setupPrompt: 'reads',
  tickets: 'reads',
  ticket: 'reads',
  tokens: 'reads',
  planFile: 'reads',
  finishedRuns: 'reads',
  cannotRunAlone: 'reads',
  planPrompt: 'reads',
  ticketRules: 'reads',
  pushPrompt: 'reads',
  install: 'runs',
  setupFindings: 'runs',
  keepFinding: 'runs',
  changeFinding: 'runs',
  create: 'runs',
  advance: 'runs',
  startWork: 'runs',
  startCoder: 'runs',
  close: 'runs',
  cancel: 'runs',
  autoSetup: 'steps',
};

type Call = (...args: unknown[]) => unknown;

// The workflow with every command that can run the repo's own commands refused until
// `trusted()` says yes. Asked at each call, so a Trust pressed later counts at once.
// `refused` hears of each refusal: the app shows the trust card again.
export function guarded(
  workflow: Workflow,
  trusted: () => Promise<boolean>,
  refused: () => void = () => undefined,
): Workflow {
  const refuse = () => {
    refused();
    return Promise.reject(new NotTrustedError());
  };
  const out: Record<string, unknown> = { ...workflow };
  for (const [key, kind] of Object.entries(KIND) as [Method, string][]) {
    const real = workflow[key] as Call;
    const checked = (run: () => unknown) => async (): Promise<unknown> =>
      (await trusted()) ? run() : refuse();
    if (kind === 'runs') out[key] = (...args: unknown[]) => checked(() => real(...args))();
    if (kind === 'steps')
      out[key] = async (...args: unknown[]) =>
        ((await real(...args)) as SetupRun[]).map((step) => ({ ...step, run: checked(step.run) }));
  }
  return out as unknown as Workflow;
}

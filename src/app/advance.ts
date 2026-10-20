import { NotTrustedError } from '@/workflow';
import type { NextEvent, ThreadEntry } from '@/shared';
import { noteAgent } from './liveAgents';
import { explainStop, stopMoved } from './nextStep';
import { messageOf, note, record, workflowOf } from './record';
import { refresh } from './refresh';
import { offerTrust } from './trustCard';
import type { AppState } from './types';

// The "agent" that stands for the tool's own step in the right panel.
const STEP = 'tool-next';

// A next step can run for many minutes (checks, e2e), so it runs outside the refresh, once per ticket.
// After the coder it runs the checks first, which can be slow: the chat says so. While it runs
// it shows as a running agent (⏳ in the tree).
export async function autoAdvance(app: AppState, projectPath: string, id: string, roles: string[]) {
  const key = `${projectPath}::${id}`;
  if (app.advancing.has(key)) return;
  app.advancing.add(key);
  const ref = { project: projectPath, thread: id };
  if (roles.includes('build'))
    record(app, ref, [
      {
        at: app.deps.now(),
        kind: 'progress',
        text: 'Next: the checks, then the review and QA.',
        shown: false,
        source: 'tool',
      },
    ]);
  noteAgent(app, ref, { kind: 'agent-start', id: STEP, about: 'Next step' });
  noteAgent(app, ref, {
    kind: 'agent-step',
    id: STEP,
    doing: roles.includes('build') ? 'running the checks' : 'starting the next step',
  });
  try {
    await advance(app, projectPath, id);
  } finally {
    app.advancing.delete(key);
    noteAgent(app, ref, { kind: 'agent-end', id: STEP });
  }
  await refresh(app, projectPath);
}

// The tool's next step, in plain words. "ready" says nothing here: the Ready card says it.
function plain(e: NextEvent, at: string): ThreadEntry | null {
  const line = (kind: ThreadEntry['kind'], text: string, shown = true): ThreadEntry => ({
    at,
    kind,
    text,
    shown,
    source: 'tool',
  });
  switch (e.kind) {
    // Status: for the activity on the right, not the chat.
    case 'started':
      if (e.what === 'qa') return line('progress', 'QA started.', false);
      if (e.what === 'review') return line('progress', 'Review started.', false);
      return line('progress', 'Review found issues: the coder is fixing them.', false);
    case 'error':
      return line(
        'error',
        `The workflow tool could not take the next step${e.reason ? `: ${e.reason}` : '.'}`,
      );
    case 'waits':
      return line('progress', `Next step: none — ${e.reason}`, false);
    case 'other':
      return line('progress', `Next step: ${e.text}`, false);
  }
}

// Let the tool take the next step (start QA or the reviewer, send findings back…). It never pushes.
export async function advance(app: AppState, projectPath: string, id: string): Promise<void> {
  const ref = { project: projectPath, thread: id };
  try {
    const results = await workflowOf(app, projectPath).advance(projectPath, id);
    record(
      app,
      ref,
      results.flatMap((r) => plain(r, app.deps.now()) ?? []),
    );
    const stuck = results.find(waitsForYou);
    if (stuck) explainStop(app, ref, stuck.reason);
  } catch (err) {
    note(app, ref, 'error', messageOf(err));
    // Not trusted: the line above says why, and the Trust card comes here.
    if (err instanceof NotTrustedError) await offerTrust(app, projectPath, true, ref);
    else explainStop(app, ref, messageOf(err));
  }
}

// You pressed next step: the ticket moves, so a stop after it is explained again.
export async function advanceByHand(app: AppState, projectPath: string, id: string) {
  stopMoved(app, { project: projectPath, thread: id });
  await advance(app, projectPath, id);
}

// The tool did nothing because you must act, or failed: the chat must not just go quiet.
const waitsForYou = (e: NextEvent): e is Extract<NextEvent, { reason: string }> =>
  e.kind === 'error' || e.kind === 'waits';

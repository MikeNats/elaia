import path from 'node:path';
import { handOffNewTickets, type TurnStart } from './ticketHandOff';
import { PROJECT_THREAD, type ThreadEntry, type ThreadRef } from '@/shared';
import type { SetupItem } from '@/workflow';
import { note, record, workflowOf } from './record';
import { keepTrust, trustedNow } from './repoTrust';
import { refresh } from './refresh';
import { nextSetup, projectRef } from './setupCards';
import { runSetup, setupStep } from './setupRun';
import { cardOpen, cardsInLine, closeCards, dropCards } from './cards';
import { inTurn } from './serial';
import { waitsForTool } from './tools';
import type { AppState } from './types';

const mark = (item: SetupItem) => (item.optional ? '⚪' : '❌');

// Only what is still missing: a done step is not news.
function card(app: AppState, project: string, items: SetupItem[]): ThreadEntry {
  const name = workflowOf(app, project).name;
  const lines = items
    .filter((i) => !i.done)
    .map((i) => `- ${mark(i)} ${i.label}${i.optional ? ' (optional)' : ''}`);
  return {
    at: app.deps.now(),
    kind: 'approval',
    text: [`**Set up ${path.basename(project)} for ${name}**`, '', ...lines].join('\n'),
    shown: true,
    source: 'tool',
    actions: [
      { kind: 'setup', label: 'Set up', value: project },
      { kind: 'skip-setup', label: 'Skip', value: project },
    ],
  };
}

// The setup card in the project chat, while something is still missing. Checked from
// files only; nothing runs until you press Set up. Shown again only when it changed.
export function offerSetup(app: AppState, project: string): Promise<void> {
  return inTurn(app, `setup:${project}`, () => offerSetupNow(app, project));
}

async function offerSetupNow(app: AppState, project: string): Promise<void> {
  if (app.setupAnswered.has(project)) return;
  const ref = projectRef(project);
  // The workflow tool, then the trust card, come first: Set up runs the tool.
  if (waitsForTool(app, project) || !(await trustedNow(app, project))) return;
  // You took the default workflow: Set up runs now, with no card to press.
  if (app.autoSetup.delete(project)) return void runSetup(app, project, true);
  const items = await workflowOf(app, project).setupStatus(project);
  if (items.every((i) => i.done || i.optional)) return dropCards(app, ref, ['setup']);
  const next = card(app, project, items);
  if (cardsInLine(app, ref).some((e) => e.text === next.text)) return;
  dropCards(app, ref, ['setup']);
  if (cardOpen(app, ref)) return;
  record(app, ref, [next]);
}

export function skipSetup(app: AppState, project: string): void {
  app.setupAnswered.add(project);
  const ref = projectRef(project);
  closeCards(app, ref, ['setup']);
  record(app, ref, [
    { at: app.deps.now(), kind: 'you', text: 'Skip', shown: true, source: 'chat' },
  ]);
  note(app, ref, 'progress', 'Setup skipped. Elaia asks again next time it starts.');
}

export const setupActions = (app: AppState) => ({
  setup: (p: string) => runSetup(app, p),
  setupStep: (p: string, key: string, choice: string) => setupStep(app, p, key, choice),
  skipSetup: (p: string) => skipSetup(app, p),
});

// After a chat turn: pick up what the agent changed. In the project chat, setup goes on if it
// is under way, with no new chat turn from here.
export async function afterTurn(app: AppState, ref: ThreadRef, turn: TurnStart): Promise<void> {
  await refresh(app, ref.project);
  // A ticket the main chat just made is planned in its own chat, not here.
  if (ref.thread === PROJECT_THREAD) handOffNewTickets(app, ref.project, turn);
  const steps = app.setupSteps.get(ref.project);
  if (ref.thread === PROJECT_THREAD && steps && !steps.has('complete')) {
    // The setup chat may have written the repo's settings (checksCmd, say): Elaia's own setup.
    if (turn.ran) await keepTrust(app, ref.project);
    await nextSetup(app, ref.project, false);
  }
}

import { handOffNewTickets, type ReplyStart } from '../tickets/plan/start';
import { MAIN_CHAT, type ChatRef } from '@/shared';
import { cardOpen, closeCards } from '../cards/line';
import { note, addLines } from '../chats/addLines';
import { keepTrust, trustedNow } from './trust/whatCanRun';
import { refresh } from '../projects/refresh';
import { oneAtATime } from '../../utils/oneAtATime';
import { projectRef } from './buttons';
import type { Workflow } from '@/server/services/tools';
import { answersOf, askOf, setupCall } from './askTool';
import { waitsForTool } from './projectTool';
import { NOT_TRUSTED_SETUP, offerTrust } from './trust/card';
import type { AppState } from '../../store/types';

// The workflow tool leads setup: Elaia asks it what comes next, shows that (one card, or a turn
// of the main chat), and sends back your answer. Elaia knows no setup step of its own.

// Asks the tool what setup does next, unless setup ended, waits for you, or cannot run yet.
export function offerSetup(app: AppState, project: string): Promise<void> {
  return oneAtATime(app, `setup:${project}`, async () => {
    if (app.setupAnswered.has(project) || app.setupAgent.has(project)) return;
    // The workflow tool, then the trust card, come first: setup runs the tool.
    if (waitsForTool(app, project) || !(await trustedNow(app, project))) return;
    // A card waits for you, or the main chat is talking: setup goes on after.
    if (cardOpen(app, projectRef(project)) || app.turns.isBusy(projectRef(project))) return;
    // Under way, or you said yes: a failure is news. Elaia only looking: it says nothing.
    const asked = app.setupGo.has(project) || app.setupAnswers.has(project);
    const slow = app.setupGo.has(project);
    await setupCall(app, project, (w) => w.setupNext(project, askOf(app, project)), {
      quiet: !asked,
      slow,
    });
  });
}

// A button on a setup card: your answer goes to the tool, and its next step comes back.
export async function setupStep(app: AppState, project: string, id: string, choice: string) {
  // One setup call at a time: a refresh that goes on with setup waits for this one.
  return oneAtATime(app, `setup:${project}`, async () => {
    const ref = projectRef(project);
    const answers = answersOf(app, project);
    if (id in answers) return;
    const value = `${id}:${choice}`;
    // The newest card with this button: the press may have closed it already.
    const pressed = app.deps.store.threads
      .read(ref)
      .flatMap((e) => e.actions ?? [])
      .findLast((a) => a.kind === 'setup-step' && a.value === value);
    closeCards(app, ref, ['setup-step']);
    addLines(app, ref, [
      {
        at: app.deps.now(),
        kind: 'you',
        text: pressed?.label ?? choice,
        shown: true,
        source: 'chat',
      },
    ]);
    answers[id] = choice;
    const ask = { ...askOf(app, project), id, choice };
    const answered = (w: Workflow) => w.setupAnswer(project, ask);
    // Failed: the tool asks it again next time.
    if (!(await setupCall(app, project, answered, { slow: true }))) delete answers[id];
  });
}

// An old Set up button, or a Set up you asked for: setup starts with your yes.
export async function startSetup(app: AppState, project: string): Promise<void> {
  if (!(await trustedNow(app, project))) {
    note(app, projectRef(project), 'error', NOT_TRUSTED_SETUP);
    return offerTrust(app, project, true);
  }
  app.setupAnswered.delete(project);
  app.setupGo.add(project);
  await offerSetup(app, project);
}

export function skipSetup(app: AppState, project: string): void {
  app.setupAnswered.add(project);
  const ref = projectRef(project);
  closeCards(app, ref, ['setup', 'setup-step']);
  addLines(app, ref, [
    { at: app.deps.now(), kind: 'you', text: 'Skip', shown: true, source: 'chat' },
  ]);
  note(app, ref, 'progress', 'Setup skipped. Elaia asks again next time it starts.');
}

export const setupActions = (app: AppState) => ({
  setup: (p: string) => startSetup(app, p),
  setupStep: (p: string, key: string, choice: string) => setupStep(app, p, key, choice),
  skipSetup: (p: string) => skipSetup(app, p),
});

// After a chat turn: pick up what the agent changed. In the project chat, setup goes on if it
// is under way: the tool's agent step counts as answered once its own turn ends (your turn
// that ends first does not count), and the tool says what is next.
export async function afterReply(app: AppState, ref: ChatRef, turn: ReplyStart): Promise<void> {
  await refresh(app, ref.project);
  // A ticket the main chat just made is planned in its own chat, not here.
  if (ref.thread === MAIN_CHAT) handOffNewTickets(app, ref.project, turn);
  const setting = app.setupAnswers.has(ref.project) && !app.setupAnswered.has(ref.project);
  if (ref.thread !== MAIN_CHAT || !setting) return;
  const agent = app.setupAgent.get(ref.project);
  if (agent && turn.setupStep === agent) {
    answersOf(app, ref.project)[agent] = 'ran';
    app.setupAgent.delete(ref.project);
  }
  // The setup chat may have written the repo's settings (an agent command, say).
  if (turn.ran) await keepTrust(app, ref.project);
  await offerSetup(app, ref.project);
}

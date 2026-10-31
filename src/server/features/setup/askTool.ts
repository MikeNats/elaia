import type { SetupReply, SetupStep } from '@/shared';
import type { SetupAsk, Workflow } from '@/server/services/tools';
import { cardOpen, cardsInLine } from '../cards/line';
import { chatReply } from '../chats/reply/reply';
import { messageOf, note, addLines, workflowOf } from '../chats/addLines';
import { keepingTrust } from './trust/whatCanRun';
import { projectRef, stepButton } from './buttons';
import type { AppState } from '../../store/types';

// Talking to the workflow tool about setup: what you answered, its cards, its replies.

const DONE = 'Setup is complete. Tell me the next feature or epic.';
export const WORKING = 'Setting up… this can take a few minutes.';

// Setup is under way: the tool asked something, and it has not ended.
export const settingUp = (app: AppState, project: string) =>
  app.setupAnswers.has(project) && !app.setupAnswered.has(project);

// Your answers for this project. Kept from the tool's first card on: setup is under way.
export function answersOf(app: AppState, project: string): Record<string, string> {
  const answers = app.setupAnswers.get(project) ?? {};
  app.setupAnswers.set(project, answers);
  return answers;
}
export const askOf = (app: AppState, project: string): SetupAsk => ({
  answers: app.setupAnswers.get(project) ?? {},
  go: app.setupGo.has(project),
  platform: app.deps.settings().platform,
});

// What the tool asks: one card, its buttons the tool's choices.
function askCard(app: AppState, project: string, step: Extract<SetupStep, { kind: 'ask' }>) {
  const ref = projectRef(project);
  if (cardsInLine(app, ref).some((e) => e.text === step.text) || cardOpen(app, ref)) return;
  const actions = step.choices.map((c) => stepButton(step.id, c.id, c.label));
  addLines(app, ref, [
    { at: app.deps.now(), kind: 'approval', text: step.text, shown: true, source: 'tool', actions },
  ]);
}

// One setup call: the tool's lines, then its next step. False when the call failed. `quiet`
// (Elaia only looked, you pressed nothing): a failure says nothing. `slow`: a step you started
// says it works on it, but only when it takes more than 2 seconds.
export async function setupCall(
  app: AppState,
  project: string,
  call: (w: Workflow) => Promise<SetupReply>,
  { quiet = false, slow = false } = {},
) {
  const ref = projectRef(project);
  let reply: SetupReply;
  const working = slow ? setTimeout(() => note(app, ref, 'progress', WORKING), 2000) : null;
  try {
    // What setup writes (an agent command, say) stays trusted: you let setup run.
    reply = await keepingTrust(app, project, () => call(workflowOf(app, project)));
  } catch (err) {
    if (!quiet) note(app, ref, 'error', messageOf(err));
    return false;
  } finally {
    if (working) clearTimeout(working);
  }
  for (const line of reply.said) note(app, ref, 'progress', line);
  const { step } = reply;
  if (step.kind === 'ask' || step.kind === 'agent') answersOf(app, project);
  if (step.kind === 'ask') askCard(app, project, step);
  else if (step.kind === 'agent') {
    app.setupAgent.set(project, step.id);
    void chatReply(app, ref, '', step.prompt, { setupStep: step.id });
  } else {
    const answered = Object.keys(app.setupAnswers.get(project) ?? {}).length > 0;
    const started = answered || app.setupGo.has(project);
    app.setupAnswered.add(project);
    app.setupGo.delete(project);
    if (step.kind === 'done' && (started || reply.said.length > 0))
      note(app, ref, 'progress', DONE);
  }
  return true;
}

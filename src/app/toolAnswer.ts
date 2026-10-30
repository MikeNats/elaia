import type { ThreadRef } from '@/shared';
import { closeCards } from './cards';
import { chatTurn } from './chat';
import { chatEntry, messageOf, note, record, workflowOf } from './record';
import { notePress } from './notebook';
import { holdCards } from './runStep';
import type { AppState } from './types';

// A button on the tool's own question: your pick goes back to the tool. Its words show, and a
// prompt it sends back runs one agent turn in this chat.
export async function answerTool(app: AppState, ref: ThreadRef, ask: string, choice: string) {
  const value = `${ask}:${choice}`;
  // The newest card with this button: the press may have closed it already.
  const pressed = app.deps.store.threads
    .read(ref)
    .flatMap((e) => e.actions ?? [])
    .findLast((a) => a.kind === 'tool-answer' && a.value === value);
  const said = pressed?.label ?? choice;
  closeCards(app, ref, ['tool-answer']);
  record(app, ref, [chatEntry(app, 'you', said)]);
  await holdCards(app, ref, async () => {
    try {
      const pick = { id: ref.thread, ask, choice };
      const reply = await workflowOf(app, ref.project).answer(ref.project, pick);
      // Only an answer the tool took counts: a failed one leaves its question open.
      notePress(app, ref, 'answer');
      for (const line of reply.said) note(app, ref, 'progress', line);
      if (reply.prompt) await chatTurn(app, ref, '', reply.prompt);
    } catch (err) {
      note(app, ref, 'error', messageOf(err));
    }
  });
}

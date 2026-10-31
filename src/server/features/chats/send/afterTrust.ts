import { runReply } from '../reply/reply';
import { queueIfBusy, waited } from './queue';
import type { AppState } from '../../../store/types';

// After Trust: the turns that waited for it, one after another. Their lines are shown already.
export async function runHeld(app: AppState, project: string): Promise<void> {
  const held = app.heldForTrust.get(project) ?? [];
  app.heldForTrust.delete(project);
  for (const turn of held) {
    if (app.disposed) return;
    if (queueIfBusy(app, turn.ref, turn, false)) continue;
    await runReply(app, turn.ref, turn.text, waited(turn));
  }
}

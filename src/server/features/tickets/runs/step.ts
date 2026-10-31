import { chatKey, type ChatRef } from '@/shared';
import type { PressStep } from '@/server/store/saved';
import { notePress } from '../notebook';
import { refresh } from '../../projects/refresh';
import type { AppState } from '../../../store/types';

// No card comes for the ticket while `work` runs; the refresh after it shows what fits then
// (the same card, if nothing moved).
export async function holdCards(
  app: AppState,
  ref: ChatRef,
  work: () => Promise<void>,
): Promise<void> {
  const key = chatKey(ref);
  app.pressing.add(key);
  try {
    await work();
  } finally {
    app.pressing.delete(key);
    await refresh(app, ref.project);
  }
}

// Your press of a ticket's step: noted in its notebook, then its work runs with no card. A
// failed note too lets go of the card.
export function runStep(
  app: AppState,
  ref: ChatRef,
  step: PressStep,
  work: () => Promise<void>,
): Promise<void> {
  return holdCards(app, ref, async () => {
    notePress(app, ref, step);
    await work();
  });
}

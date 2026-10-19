import { autoAdvance } from './advance';
import { offerTrust } from './trustCard';
import type { AppState } from './types';

// Background runs that ended: the tool takes the next step on its own (autoAdvance). Not
// trusted: the steps wait, the Trust card comes in each ticket's chat, and they run after Trust.
export async function nextSteps(
  app: AppState,
  project: string,
  ended: { id: string; roles: string[] }[],
  trusted: boolean,
) {
  if (!app.deps.settings().autoAdvance) return;
  if (trusted) {
    const held = app.heldSteps.get(project) ?? [];
    app.heldSteps.delete(project);
    for (const { id, roles } of [...held, ...ended]) void autoAdvance(app, project, id, roles);
    return;
  }
  if (ended.length === 0) return;
  app.heldSteps.set(project, [...(app.heldSteps.get(project) ?? []), ...ended]);
  for (const { id } of ended) await offerTrust(app, project, true, { project, thread: id });
}

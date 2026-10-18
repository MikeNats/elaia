import { startHandshake } from '@/plugins';
import type { Workflow } from '@/workflow';
import { pluginsOf, workflowSafe } from './tools';
import type { AppState } from './types';

// The pick card waits this long for a plugin; one still starting may show on a later card.
const CARD_WAIT_MS = 5_000;

// Waits for a handshake, but never longer than the card may wait.
function shortly(work: Promise<unknown> | null): Promise<unknown> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise((done) => (timer = setTimeout(done, CARD_WAIT_MS)));
  return Promise.race([work?.catch(() => undefined), late]).finally(() => clearTimeout(timer));
}

// Every plugin that starts, for the pick card; the ones that do not (or still start), with why.
export async function usableTools(
  app: AppState,
): Promise<{ tools: Workflow[]; broken: Workflow[] }> {
  const plugins = pluginsOf(app);
  await Promise.all(plugins.map((p) => shortly(startHandshake(p))));
  const all = plugins.map((p) => workflowSafe(app, p));
  return { tools: all.filter((t) => !t.problem), broken: all.filter((t) => t.problem) };
}

// Of these tools, the ones that find themselves set up in this project.
export async function toolsFound(tools: Workflow[], project: string): Promise<Workflow[]> {
  const found = await Promise.all(tools.map((t) => t.isInstalled(project).catch(() => false)));
  return tools.filter((_, i) => found[i]);
}

import { startHandshake } from '@/server/services/tools/plugin';
import type { Workflow } from '@/server/services/tools';
import { cardOpen, closeCards, dropCards } from '../cards/line';
import { useDefault } from './defaultTool';
import { NO_TOOL, noTool } from './noTool';
import { pickCard } from './pickCard';
import { chatLineNow, note, postScreenState, addLines } from '../chats/addLines';
import { refresh } from '../projects/refresh';
import { offerSetup } from './steps';
import { projectRef } from './buttons';
import { pluginsOf, saveTool, toolOf, waitsForTool, workflowSafe } from './projectTool';
import { offerTrust } from './trust/card';
import { oneAtATime } from '../../utils/oneAtATime';
import type { AppState } from '../../store/types';

const PICKED = 'Workflow tool: ';
const NONE_PICKED =
  'No workflow tool: this project has no tickets. The main chat still helps with the code.';

// The pick card waits this long for a plugin; one still starting may show on a later card.
const CARD_WAIT_MS = 5_000;

// Waits for a handshake, but never longer than the card may wait.
function shortly(work: Promise<unknown> | null): Promise<unknown> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise((done) => (timer = setTimeout(done, CARD_WAIT_MS)));
  return Promise.race([work?.catch(() => undefined), late]).finally(() => clearTimeout(timer));
}

// Every plugin that starts, for the pick card; the ones that do not (or still start), with why.
async function usableTools(app: AppState): Promise<{ tools: Workflow[]; broken: Workflow[] }> {
  const plugins = pluginsOf(app);
  await Promise.all(plugins.map((p) => shortly(startHandshake(p))));
  const all = plugins.map((p) => workflowSafe(app, p));
  return { tools: all.filter((t) => !t.problem), broken: all.filter((t) => t.problem) };
}

// Of these tools, the ones that find themselves set up in this project.
async function toolsFound(tools: Workflow[], project: string): Promise<Workflow[]> {
  const found = await Promise.all(tools.map((t) => t.isInstalled(project).catch(() => false)));
  return tools.filter((_, i) => found[i]);
}

// The card in the main chat: the tool this repo already uses, default or your own, or a pick
// from all of them. `all` is Pick another and I have my own: every tool, and None.
export async function offerPick(app: AppState, project: string, all = false): Promise<void> {
  if (cardOpen(app, projectRef(project))) return;
  const { tools, broken } = await usableTools(app);
  const found = all ? [] : await toolsFound(tools, project);
  // Asking the plugins takes time: a tool may be picked, or a card shown, meanwhile.
  if (!waitsForTool(app, project) || cardOpen(app, projectRef(project))) return;
  const only = found.length === 1 ? found[0] : undefined;
  const card = pickCard(app, project, { tools, broken, only, all });
  addLines(app, projectRef(project), [{ ...chatLineNow(app, 'approval', card.text), ...card }]);
}

// Still waiting for your pick and no card on screen (Clear hid it, say): show it again.
export function offerPickIfMissing(app: AppState, project: string): Promise<void> {
  return oneAtATime(app, `pick:${project}`, async () => {
    if (waitsForTool(app, project)) return offerPick(app, project);
    // It has its tool: an old Which workflow card no longer fits, and held every later card of
    // the main chat behind it (one from Oct 18 hid the Trust card, 2026-10-30).
    dropCards(app, projectRef(project), ['use-default', 'pick-tool']);
  });
}

// The project has its tool: an old card's button says so and changes nothing.
export function alreadyPicked(app: AppState, project: string): boolean {
  if (waitsForTool(app, project)) return false;
  const tool = app.deps.store.projects.get(project)?.tool;
  const said =
    tool === NO_TOOL
      ? 'This project already has no workflow tool (you picked None).'
      : `This project already uses ${toolOf(app, project).name}.`;
  note(app, projectRef(project), 'progress', said);
  return true;
}

// Your pick: saved for this project, then Trust and Set up go on as for any project.
// `typed`: you typed its command, so your line is in the chat already, and Run it checked the
// wait just before it saved the plugin (a plugin that failed, given again, ends the wait).
export async function useTool(
  app: AppState,
  project: string,
  id: string,
  typed = false,
): Promise<void> {
  const ref = projectRef(project);
  if (!typed && alreadyPicked(app, project)) return;
  const tool = id === NO_TOOL ? noTool : (await usableTools(app)).tools.find((t) => t.id === id);
  if (!tool) return note(app, ref, 'error', `There is no workflow tool called ${id}.`);
  if (!typed)
    addLines(app, ref, [chatLineNow(app, 'you', id === NO_TOOL ? 'None' : `Use ${tool.name}`)]);
  saveTool(app, project, tool);
  closeCards(app, ref, ['use-tool']);
  const said = id === NO_TOOL ? NONE_PICKED : `${PICKED}${tool.name}.`;
  note(app, ref, 'progress', said);
  postScreenState(app);
  await refresh(app, project);
  await offerTrust(app, project);
  await offerSetup(app, project);
}

export const toolActions = (app: AppState) => ({
  useTool: (p: string, id: string) => useTool(app, p, id),
  useDefault: (p: string) => useDefault(app, p),
  pickTool: (p: string) => {
    closeCards(app, projectRef(p), ['pick-tool']);
    return offerPick(app, p, true);
  },
});

import { cardOpen, closeCards } from './cards';
import { useDefault } from './defaultWorkflow';
import { NO_TOOL, noTool } from './noTool';
import { pickCard } from './pickCards';
import { chatEntry, note, postSnapshot, record } from './record';
import { refresh } from './refresh';
import { offerSetup } from './setup';
import { projectRef } from './setupCards';
import { saveTool, toolOf, waitsForTool } from './tools';
import { offerTrust } from './trustCard';
import { inTurn } from './serial';
import type { AppState } from './types';
import { toolsFound, usableTools } from './usableTools';

const PICKED = 'Workflow tool: ';
const NONE_PICKED =
  'No workflow tool: this project has no tickets. The main chat still helps with the code.';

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
  record(app, projectRef(project), [{ ...chatEntry(app, 'approval', card.text), ...card }]);
}

// Still waiting for your pick and no card on screen (Clear hid it, say): show it again.
export function offerPickIfMissing(app: AppState, project: string): Promise<void> {
  return inTurn(app, `pick:${project}`, async () => {
    if (waitsForTool(app, project)) await offerPick(app, project);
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
    record(app, ref, [chatEntry(app, 'you', id === NO_TOOL ? 'None' : `Use ${tool.name}`)]);
  saveTool(app, project, tool);
  closeCards(app, ref, ['use-tool']);
  const said = id === NO_TOOL ? NONE_PICKED : `${PICKED}${tool.name}.`;
  note(app, ref, 'progress', said);
  postSnapshot(app);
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

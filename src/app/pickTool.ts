import { entriesLeftOut } from '@/plugins';
import type { EntryAction } from '@/shared';
import { NO_TOOL, noTool } from './noTool';
import { chatEntry, note, postSnapshot, record } from './record';
import { refresh } from './refresh';
import { offerSetup } from './setup';
import { projectRef } from './setupCards';
import { saveTool, toolOf, toolsFound, usableTools, waitsForTool } from './tools';
import { offerTrust } from './trustCard';
import { inTurn } from './serial';
import type { AppState } from './types';

const use = (id: string, label: string): EntryAction => ({ kind: 'use-tool', label, value: id });
const TYPE_IT =
  'Or type its plugin command here (the program that connects the tool to Elaia), and press Send.';

// The card's question: a new project, or one whose tool is not known on this machine.
function whichText(app: AppState, project: string): string {
  const entry = app.deps.store.projects.get(project);
  if (entry?.ask || !entry?.tool) return '**Which workflow tool should this project use?**';
  return `**This project uses the workflow tool "${entry.tool}", which is not known on this machine.**`;
}

// Your settings entries with no command and an id no plugin has, with why they are not used.
const leftOut = (app: AppState) =>
  entriesLeftOut(app.deps.store.plugins.list(), app.deps.settings().plugins ?? []).map(
    (p) =>
      `- The plugin "${p.id}" in your settings has no command, and no plugin you added has this id, so it is not used. Give it a command, or type its plugin command here.`,
  );

// The card in the main chat: the tool this repo already uses, or a pick from all of them.
// `all` is Pick another: every tool, and None.
export async function offerPick(app: AppState, project: string, all = false): Promise<void> {
  const { tools, broken } = await usableTools(app);
  const found = all ? [] : await toolsFound(app, project);
  const only = found.length === 1 ? found[0] : undefined;
  const card = only
    ? {
        text: `**This repo uses ${only.name}.** Use it for this project?`,
        actions: [
          use(only.id, `Use ${only.name}`),
          { kind: 'pick-tool' as const, label: 'Pick another', value: project },
        ],
      }
    : {
        text: `${whichText(app, project)}\n\n${TYPE_IT}`,
        actions: [...tools.map((t) => use(t.id, t.name)), use(NO_TOOL, 'None')],
      };
  const notes = [...broken.map((t) => `- ${t.problem}`), ...leftOut(app)];
  const text = notes.length > 0 ? `${card.text}\n\n${notes.join('\n')}` : card.text;
  record(app, projectRef(project), [{ ...chatEntry(app, 'approval', text), ...card, text }]);
}

// Still waiting for your pick and no card on screen (Clear hid it, say): show it again.
export function offerPickIfMissing(app: AppState, project: string): Promise<void> {
  return inTurn(app, `pick:${project}`, async () => {
    if (!waitsForTool(app, project)) return;
    const thread = app.deps.store.threads.read(projectRef(project));
    const shown = thread.slice(thread.findLastIndex((e) => e.kind === 'cleared') + 1);
    if (shown.some((e) => e.actions?.some((a) => a.kind === 'use-tool'))) return;
    await offerPick(app, project);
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
// `typed`: you typed its command, so your line is in the chat already.
export async function useTool(
  app: AppState,
  project: string,
  id: string,
  typed = false,
): Promise<void> {
  const ref = projectRef(project);
  if (alreadyPicked(app, project)) return;
  const tool = id === NO_TOOL ? noTool : (await usableTools(app)).tools.find((t) => t.id === id);
  if (!tool) return note(app, ref, 'error', `There is no workflow tool called ${id}.`);
  if (!typed)
    record(app, ref, [chatEntry(app, 'you', id === NO_TOOL ? 'None' : `Use ${tool.name}`)]);
  saveTool(app, project, tool);
  const said =
    id === NO_TOOL
      ? 'No workflow tool: this project has no tickets. The main chat still helps with the code.'
      : `Workflow tool: ${tool.name}.`;
  note(app, ref, 'progress', said);
  postSnapshot(app);
  await refresh(app, project);
  await offerTrust(app, project);
  await offerSetup(app, project);
}

export const toolActions = (app: AppState) => ({
  useTool: (p: string, id: string) => useTool(app, p, id),
  pickTool: (p: string) => offerPick(app, p, true),
});

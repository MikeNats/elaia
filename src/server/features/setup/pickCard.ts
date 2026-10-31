import { entriesLeftOut } from '@/server/services/tools/plugin';
import type { LineAction } from '@/shared';
import type { Workflow } from '@/server/services/tools';
import { NO_TOOL } from './noTool';
import { pluginsOf } from './projectTool';
import type { AppState } from '../../store/types';

// The tool card in a project's main chat: its texts and buttons.
const use = (id: string, label: string): LineAction => ({ kind: 'use-tool', label, value: id });
const TYPE_IT =
  'Or type its plugin command here (the program that connects the tool to Elaia), and press Send.';
const CHOOSE = [
  '**Which workflow do you want for this project?**',
  '',
  'The default workflow plans, codes and reviews your tickets. Or bring your own workflow tool.',
].join('\n');
const OWN =
  '**Your own workflow tool:** type its plugin command or path here (a program like `<tool>-elaia`), and press Send.';

// A new project: no workflow tool asked for yet.
export function isNew(app: AppState, project: string): boolean {
  const entry = app.deps.store.projects.get(project);
  return !entry?.tool || entry.ask === true;
}

// The card's question: a new project, or one whose tool is not known here or will not start.
function whichText(app: AppState, project: string): string {
  const entry = app.deps.store.projects.get(project);
  if (!entry?.tool || entry.ask) return OWN;
  const known = pluginsOf(app).some((p) => p.id === entry.tool);
  const why = known ? 'whose plugin cannot start now' : 'which is not known on this machine';
  return `**This project uses the workflow tool "${entry.tool}", ${why}.**`;
}

// Your settings entries with no command and an id no plugin has, with why they are not used.
const leftOut = (app: AppState) =>
  entriesLeftOut(app.deps.store.plugins.list(), app.deps.settings().plugins ?? []).map(
    (p) =>
      `- The plugin "${p.id}" in your settings has no command, and no plugin you added has this id, so it is not used. Give it a command, or type its plugin command here.`,
  );

// A new project's first card: the default workflow, or your own.
function chooseCard(project: string) {
  return {
    text: CHOOSE,
    actions: [
      { kind: 'use-default' as const, label: 'Use the default workflow', value: project },
      { kind: 'pick-tool' as const, label: 'I have my own', value: project },
    ],
  };
}

// The tools Elaia can use now, the ones it cannot (with why), the one this repo uses, and
// whether you asked for every tool (Pick another, I have my own).
interface Found {
  tools: Workflow[];
  broken: Workflow[];
  only: Workflow | undefined;
  all: boolean;
}

// The tool this repo already uses, default or your own, or every tool and None.
export function pickCard(app: AppState, project: string, found: Found) {
  const { tools, broken, only, all } = found;
  if (!only && !all && isNew(app, project) && app.deps.settings().defaultWorkflow)
    return chooseCard(project);
  const card = only
    ? {
        text: `**This repo uses ${only.name}.** Use it for this project?`,
        actions: [
          use(only.id, `Use ${only.name}`),
          { kind: 'pick-tool' as const, label: 'Pick another', value: project },
        ],
      }
    : {
        text: isNew(app, project) ? OWN : `${whichText(app, project)}\n\n${TYPE_IT}`,
        actions: [...tools.map((t) => use(t.id, t.name)), use(NO_TOOL, 'None')],
      };
  const notes = [...broken.map((t) => `- ${t.problem}`), ...leftOut(app)];
  return { ...card, text: notes.length > 0 ? `${card.text}\n\n${notes.join('\n')}` : card.text };
}

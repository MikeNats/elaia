import { MAIN_CHAT } from '@/shared';
import { note } from '../chats/addLines';
import type { AppState } from '../../store/types';

const NOT_SET_UP =
  'This project is not set up yet. To set it up, tell this chat: set up this project';
const NO_TOOL_FOUND =
  'No workflow tool was found, so this project has no tickets. This chat still helps with the code. Add a tool in your User settings: elaia.plugins or elaia.defaultWorkflow.';

// One plain line in the main chat. Once per chat, until your next Clear hides it.
function sayOnce(app: AppState, project: string, text: string): void {
  const ref = { project, thread: MAIN_CHAT };
  const all = app.deps.store.threads.read(ref);
  const shown = all.slice(all.findLastIndex((e) => e.kind === 'cleared') + 1);
  if (!shown.some((e) => e.text === text)) note(app, ref, 'progress', text);
}

// No tool found: which settings to use, and how to install the default one. Elaia runs nothing.
export function sayNoTool(app: AppState, project: string): void {
  const install = app.deps.settings().defaultWorkflow?.install;
  const how = install ? ` To install the default one, run: ${install}` : '';
  sayOnce(app, project, `${NO_TOOL_FOUND}${how}`);
}

// The project's tool says it is not installed here. You start the setup; Elaia never does.
export const sayNotSetUp = (app: AppState, project: string) => sayOnce(app, project, NOT_SET_UP);

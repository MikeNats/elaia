import { modelName, type AgentEvent } from '@/server/services/agents';
import { chatKey, type ChatRef } from '@/shared';
import { postScreenState } from '../addLines';
import type { AppState } from '../../../store/types';

// Claude's first line of a turn: the newest command list per project, the model per chat.
export function noteFirstLine(app: AppState, ref: ChatRef, e: AgentEvent): void {
  if (e.kind !== 'init') return;
  const key = chatKey(ref);
  const name = e.model ? modelName(e.model) : null;
  const sameName = !name || app.modelNames.get(key) === name;
  const old = app.slashCommands.get(ref.project) ?? [];
  const sameList = e.slashCommands.length === 0 || old.join('\n') === e.slashCommands.join('\n');
  if (name) app.modelNames.set(key, name);
  if (!sameList) {
    app.slashCommands.set(ref.project, e.slashCommands);
    app.deps.store.commands.write(ref.project, e.slashCommands);
  }
  if (!sameName || !sameList) postScreenState(app);
}

export const slashCommandsView = (app: AppState) => Object.fromEntries(app.slashCommands);
export const modelNamesView = (app: AppState) => Object.fromEntries(app.modelNames);

import {
  threadKey,
  type CommitChoice,
  type LiveAgent,
  type Snapshot,
  type ThreadRef,
} from '@/shared';

export interface Choice {
  id: string;
  label: string;
}

// What the bar under a chat's input shows. An empty list: the agent has no such thing.
export interface ChatBarInfo {
  models: Choice[];
  efforts: Choice[];
  // This chat's picks.
  model: string;
  effort: string;
  // The real model name, once a turn in this chat said it ("Opus 5.5").
  modelName: string | null;
  // The agent's slash commands in this project; null until a turn says them.
  commands: string[] | null;
  // Helper agents this chat runs now.
  agents: LiveAgent[];
  // Ask or Auto, for every chat; and whether this chat's agent may commit.
  permissions: 'ask' | 'auto';
  commit: CommitChoice;
}

export const NO_BAR: ChatBarInfo = {
  models: [],
  efforts: [],
  model: 'default',
  effort: 'default',
  modelName: null,
  commands: null,
  agents: [],
  permissions: 'auto',
  commit: 'commit',
};

export function barOf(snapshot: Snapshot, ref: ThreadRef): ChatBarInfo {
  const key = threadKey(ref);
  return {
    models: snapshot.models ?? [],
    efforts: snapshot.efforts ?? [],
    model: snapshot.chosenModels?.[key] ?? 'default',
    effort: snapshot.chosenEfforts?.[key] ?? 'default',
    modelName: snapshot.modelNames?.[key] ?? null,
    commands: snapshot.slashCommands?.[ref.project] ?? null,
    agents: snapshot.agents?.[key] ?? [],
    permissions: snapshot.permissions ?? 'auto',
    commit: snapshot.chosenCommits?.[key] ?? 'commit',
  };
}

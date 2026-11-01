import {
  chatKey,
  type CommitChoice,
  type LiveAgent,
  type ScreenState,
  type ChatRef,
} from '@/shared';

export interface Choice {
  id: string;
  label: string;
}

// What the bar under a chat's input shows.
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
  // Whether this chat's agent may commit.
  commit: CommitChoice;
}

export function barOf(snapshot: ScreenState, ref: ChatRef): ChatBarInfo {
  const key = chatKey(ref);
  return {
    models: snapshot.models ?? [],
    efforts: snapshot.efforts ?? [],
    model: snapshot.chosenModels?.[key] ?? 'default',
    effort: snapshot.chosenEfforts?.[key] ?? 'default',
    modelName: snapshot.modelNames?.[key] ?? null,
    commands: snapshot.slashCommands?.[ref.project] ?? null,
    agents: snapshot.agents?.[key] ?? [],
    commit: snapshot.chosenCommits?.[key] ?? 'commit',
  };
}

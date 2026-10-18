import { PROJECT_THREAD, type EntryAction, type ThreadRef } from '@/shared';

export const projectRef = (project: string): ThreadRef => ({ project, thread: PROJECT_THREAD });

// A button on a setup card: the tool's step id and its choice id.
export const stepButton = (step: string, choice: string, label: string): EntryAction => ({
  kind: 'setup-step',
  label,
  value: `${step}:${choice}`,
});

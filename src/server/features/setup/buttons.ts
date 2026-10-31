import { MAIN_CHAT, type LineAction, type ChatRef } from '@/shared';

export const projectRef = (project: string): ChatRef => ({ project, thread: MAIN_CHAT });

// A button on a setup card: the tool's step id and its choice id.
export const stepButton = (step: string, choice: string, label: string): LineAction => ({
  kind: 'setup-step',
  label,
  value: `${step}:${choice}`,
});

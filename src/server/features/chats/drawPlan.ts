import path from 'node:path';
import type { ChatRef } from '@/shared';
import { workflowOf } from '@/server/features/setup/projectTool';
import type { AppState } from '@/server/store/inMemory';
import { chatReply } from './chatTurn';

// The words for any tool's plan: Elaia's chat draws Mermaid as a real picture.
const drawWords = (file: string) =>
  [
    `Read the plan file ${file}.`,
    'Draw this plan as one Mermaid diagram in your answer: each task in build order, the files',
    'each task touches, and arrows for how they connect. Put short plain words beside each part.',
    'Change no file, and start no build step. Then stop.',
  ].join('\n');

// STORY: Show the plan map. One turn in the ticket's chat draws its plan, for every tool.
export function drawPlan(app: AppState, ref: ChatRef): Promise<void> {
  const file = path.join(ref.project, workflowOf(app, ref.project).planFile(ref.thread));
  return chatReply(app, ref, 'Show the plan map', drawWords(file));
}

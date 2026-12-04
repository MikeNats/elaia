import path from 'node:path';
import type { ChatRef } from '@/shared';
import { workflowOf } from '@/server/features/setup/projectTool';
import type { AppState } from '@/server/store/inMemory';
import { chatReply } from './chatTurn';

// The words for any tool's plan: a picture of how the feature works for the person, not of the
// code (his call, 2026-12-04). Elaia's chat draws Mermaid as a real picture.
const drawWords = (file: string) =>
  [
    `Read the plan file ${file}. Change no file, and start no build step.`,
    'Show me how this feature will work, not how the code is laid out:',
    '1. One Mermaid flowchart, from what I do to what I see. About 8 boxes at most. Short plain',
    '   words in every box (use <br/> for a second line), and a label on every arrow.',
    '2. One small table that walks through a real example, with real values.',
    '3. The plan steps as a short numbered list, one plain line each.',
    'No file names, function names or code, unless I ask for them.',
  ].join('\n');

// STORY: Show the plan map. One turn in the ticket's chat draws its plan, for every tool.
export function drawPlan(app: AppState, ref: ChatRef): Promise<void> {
  const file = path.join(ref.project, workflowOf(app, ref.project).planFile(ref.thread));
  return chatReply(app, ref, 'Show the plan map', drawWords(file));
}

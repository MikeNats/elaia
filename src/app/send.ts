import type { ThreadRef } from '@/shared';
import { takeToolLine } from './addTool';
import { wordsOnCard } from './cardWords';
import { toAgent } from './chat';
import { planOnFirstLine } from './ticketHandOff';
import type { AppState } from './types';

// A line you typed in a chat.
export async function send(app: AppState, ref: ThreadRef, text: string): Promise<void> {
  // VS Code is closing: the message is not taken (it would only wait for ever).
  if (app.disposed) return;
  // Your words may answer the open card: Elaia presses the button they mean.
  const said = await wordsOnCard(app, ref, text);
  if (said === 'pressed') return;
  // No button fits, and your line shows already.
  if (said === 'shown') return toAgent(app, ref, text, true);
  // A project waiting for its tool: your line is the tool's plugin command, for Elaia only.
  if (await takeToolLine(app, ref, text)) return;
  if (planOnFirstLine(app, ref, text)) return;
  await toAgent(app, ref, text);
}

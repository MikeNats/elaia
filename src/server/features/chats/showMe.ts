import type { ChatRef } from '@/shared';
import { chatReply } from './reply/reply';
import type { AppState } from '../../store/types';

const ASK =
  'Draw this as a small picture here in the chat: a Mermaid diagram or a text tree, with ' +
  'short words beside each part. No HTML page, and open nothing.';

// The first words of a message, for your line in the chat.
const shortOf = (text: string): string => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > 60 ? `${line.slice(0, 60)}…` : line;
};

// Show me on a message or a card: the chat draws it as a picture, in the chat. An agent with a
// show-me command asks through it; any other agent gets the same plain words.
export function showMe(app: AppState, ref: ChatRef, text: string): Promise<void> {
  const quoted = text.split('\n').map((line) => `> ${line}`);
  const ask = [ASK, '', ...quoted].join('\n');
  const skill = (app.slashCommands.get(ref.project) ?? []).includes('show-me');
  return chatReply(app, ref, `Show me: ${shortOf(text)}`, skill ? `/show-me ${ask}` : ask);
}

import { tmpdir } from 'node:os';
import { parseClaudeLine } from '@/agents';
import { startProcess } from '@/chat';
import {
  cardKey,
  PROJECT_THREAD,
  type EntryAction,
  type ThreadEntry,
  type ThreadRef,
} from '@/shared';
import { cardsInLine } from './cards';
import { ASK } from './limitsRefresh';
import { press, pressable } from './press';
import { chatEntry, record } from './record';
import { waitsForTool } from './tools';
import type { AppState } from './types';

// You may answer a card in words instead of a button. Elaia presses the button they mean.

// A one-word answer from a small model; a stuck one is stopped after this.
const PICK_TIMEOUT_MS = 30_000;

// What your words did: pressed a button, or only shown (no button fits; your line is in the
// chat now). Null: no card with buttons is open here, nothing was done.
export type Said = 'pressed' | 'shown' | null;

const plain = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

// Your words are a button's own name, or a setup choice's id: that button.
function byName(buttons: EntryAction[], text: string): EntryAction | null {
  const said = plain(text);
  const choice = (b: EntryAction) => (b.kind === 'setup-step' ? b.value.split(':')[1] : '');
  const named = buttons.filter((b) => plain(b.label) === said || plain(choice(b) ?? '') === said);
  return named.length === 1 ? named[0]! : null;
}

function pickPrompt(card: ThreadEntry, buttons: EntryAction[], text: string): string {
  return [
    'A chat shows a card with buttons. The person typed words instead of pressing one.',
    '',
    'The card:',
    card.text,
    '',
    'Its buttons:',
    ...buttons.map((b, i) => `${i + 1}. ${b.label}`),
    '',
    'The person typed:',
    text,
    '',
    'Which button do their words clearly choose? Answer with its number only.',
    'Answer 0 when they choose none: a question, a doubt, a command, or anything else.',
  ].join('\n');
}

// Asks your agent once, with no tools, which button the words mean. Null: none, or no answer.
async function byAgent(app: AppState, card: ThreadEntry, buttons: EntryAction[], text: string) {
  const s = app.deps.settings();
  const claude = s.agent === 'claude';
  const said: string[] = [];
  const run = startProcess({
    command: claude ? s.claudePath : 'sh',
    args: claude ? ASK : ['-c', s.agentCommand],
    cwd: tmpdir(),
    input: pickPrompt(card, buttons, text),
    onLine(line) {
      if (!claude) return void said.push(line);
      for (const e of parseClaudeLine(line)) if (e.kind === 'text') said.push(e.text);
    },
  });
  const timer = setTimeout(() => run.stop(), PICK_TIMEOUT_MS);
  const ended = await run.done;
  clearTimeout(timer);
  if (ended.code !== 0) return null;
  const n = Number(/\d+/.exec(said.join(' '))?.[0] ?? 0);
  return buttons[n - 1] ?? null;
}

const stillOpen = (app: AppState, ref: ThreadRef, card: ThreadEntry) =>
  cardsInLine(app, ref).some((e) => cardKey(e) === cardKey(card));

// No guess: Trust and Cut the tickets (only you decide those), and a project waiting for its
// tool (your line may be its plugin command, and no agent sees it).
const nameOnly = (app: AppState, ref: ThreadRef, buttons: EntryAction[]) =>
  buttons.some((b) => b.kind === 'trust' || b.kind === 'cut-epic') ||
  (ref.thread === PROJECT_THREAD && waitsForTool(app, ref.project));

// Your line, while a card with buttons is open in this chat. A button's own name presses it.
// Other words show at once, and the agent says which button they mean, if any.
export async function wordsOnCard(app: AppState, ref: ThreadRef, text: string): Promise<Said> {
  const card = cardsInLine(app, ref)[0];
  const buttons = (card?.actions ?? []).filter(pressable);
  if (!card || buttons.length === 0) return null;
  const named = byName(buttons, text);
  if (named) {
    await press(app, ref, card, named);
    return 'pressed';
  }
  if (nameOnly(app, ref, buttons)) return null;
  record(app, ref, [chatEntry(app, 'you', text)]);
  const picked = await byAgent(app, card, buttons, text).catch(() => null);
  // A button pressed meanwhile closed the card: your words are a plain message now.
  if (!picked || !stillOpen(app, ref, card)) return 'shown';
  await press(app, ref, card, picked);
  return 'pressed';
}

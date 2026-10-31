import { createHash } from 'node:crypto';
import { RULE_VALUE, type LineAction, type RulesChoice, type RuleToKeep } from '@/shared';
import type { Notebook, NotebookLine } from '@/server/store/saved';
import type { Card } from '../../cards/ticketCard';
import { keepName } from '../../cards/names';

// The rules card at Close: every rule the tool learned in this ticket, with your Keep or Drop so
// far. Both are lines of the ticket's notebook, so a reload loses nothing.

type RulesLine = Extract<NotebookLine, { kind: 'rules' }>;
type AnswersLine = Extract<NotebookLine, { kind: 'answers' }>;

// The rules your Close found waiting.
export const onRules = (book: Notebook, rules: RuleToKeep[], at: string): Notebook => ({
  ...book,
  history: [...book.history, { at, kind: 'rules', rules }],
});

// Your answers to them so far.
export const onAnswers = (book: Notebook, said: string, at: string): Notebook => ({
  ...book,
  history: [...book.history, { at, kind: 'answers', said }],
});

// The rule list in 8 letters: a button made for another list no longer fits.
export const listKey = (rules: RuleToKeep[]) =>
  createHash('sha1')
    .update(rules.map((r) => `${r.id}\n${r.text}`).join('\n'))
    .digest('hex')
    .slice(0, 8);

// The rules from your last Close and your answers so far. Null: no rules card fits (none
// waited, each has its answer, or a press or the tool's new facts came since).
export function rulesNow(book: Notebook): { rules: RuleToKeep[]; said: string } | null {
  const at = book.history.findLastIndex((l) => l.kind === 'rules');
  const line = book.history[at] as RulesLine | undefined;
  if (!line) return null;
  const after = book.history.slice(at + 1);
  if (after.some((l) => l.kind === 'press' || l.kind === 'tool')) return null;
  const said = after.filter((l): l is AnswersLine => l.kind === 'answers').at(-1)?.said ?? '';
  return said.length < line.rules.length ? { rules: line.rules, said } : null;
}

// A button's value: the list's key, and your answers with this press. Null: not one Elaia made.
export function readRuleValue(value: string): { list: string; said: string } | null {
  const found = RULE_VALUE.exec(value);
  return found ? { list: found[1] ?? '', said: found[2] ?? '' } : null;
}

// Your answers, as the close sends them.
export const choiceOf = (rules: RuleToKeep[], said: string): RulesChoice => ({
  keep: rules.filter((_, i) => said[i] === 'k').map((r) => r.id),
  drop: rules.filter((_, i) => said[i] === 'd').map((r) => r.id),
});

const WHO = { you: 'From you', agent: 'From an agent' } as const;
const answer = (c: string | undefined) => (c === 'k' ? ' — kept' : c === 'd' ? ' — dropped' : '');

export function keepCard(book: Notebook): Card | null {
  const now = rulesNow(book);
  if (!now) return null;
  const { rules, said } = now;
  const key = listKey(rules);
  const left = rules.length - said.length;
  const button = (label: string, add: string): LineAction => ({
    kind: 'keep-rules',
    label,
    value: `${key}:${said}${add}`,
  });
  const [all, none] =
    said === ''
      ? (['Keep all', 'Drop all'] as const)
      : (['Keep the rest', 'Drop the rest'] as const);
  const text = [
    '**Rules to keep**',
    '',
    'The tool learned these in this ticket. Every later agent in this repo reads a rule you keep.',
    'When each one has your answer, the ticket closes.',
    '',
    ...rules.map((r, i) => `${i + 1}. ${WHO[r.from]}: ${r.text}${answer(said[i])}`),
    '',
    `Rule ${said.length + 1}: keep it?`,
  ].join('\n');
  const actions = [
    button('Keep', 'k'),
    button('Drop', 'd'),
    ...(left > 1 ? [button(all, 'k'.repeat(left)), button(none, 'd'.repeat(left))] : []),
  ];
  return { name: keepName(key, said), source: 'chat', text, actions, rings: false };
}

import type { ChatLine, Typing } from '@/shared';

// An old saved card and the marks that closed it never show, not even with details: they hold
// nothing. The lines around them show as usual.
const NEVER = new Set<ChatLine['kind']>(['approval', 'answered', 'dropped']);

// A note shows as one grey line, so it counts as history too. With details on it shows whole.
export function onScreen(entries: ChatLine[], details: boolean, busy = false) {
  const listed = entries.filter((e) => !NEVER.has(e.kind));
  const notes = notesOf(listed, busy);
  const shown = listed.filter((e) => e.shown);
  const hidden = listed.length - shown.length + notes.size;
  if (details) return { hidden, visible: listed, notes: new Set<ChatLine>() };
  return { hidden, visible: shown, notes };
}

const isWords = (e: ChatLine) =>
  e.source === 'chat' && (e.kind === 'agent' || e.kind === 'question');

// One question, one answer: of a turn's words only the last is a card, the ones before are notes.
// While the turn runs, its newest words are a note too once a tool ran after them.
export function notesOf(entries: ChatLine[], busy: boolean): Set<ChatLine> {
  const notes = new Set<ChatLine>();
  const newest = new Map<string, ChatLine>();
  for (const e of entries.filter(isWords)) {
    const before = e.turn ? newest.get(e.turn) : undefined;
    if (before) notes.add(before);
    if (e.turn) newest.set(e.turn, e);
  }
  const turn = entries.findLast((e) => e.turn)?.turn;
  const words = turn ? newest.get(turn) : undefined;
  const after = words ? entries.slice(entries.indexOf(words)) : [];
  if (busy && words && after.some((e) => e.turn === turn && e.kind === 'tool')) notes.add(words);
  return notes;
}

// A note's grey line: its first line, without Markdown marks.
export const firstLine = (text: string) =>
  (text.split('\n').find((line) => line.trim()) ?? '')
    .replace(/^\s*(#+|>|[-*]|\d+\.)\s+/, '')
    .replace(/\*\*|`/g, '')
    .trim();

// The words being typed, as their turn's newest line.
export const typingLine = (t: Typing): ChatLine => ({
  at: t.at,
  kind: 'agent',
  text: t.text,
  shown: true,
  source: 'chat',
  turn: t.turn,
});

// A step's tool in plain words, for the line under "is working…": what it does, and to what.
// Any other tool shows its own name.
const PLAIN: Record<string, [string, string]> = {
  Bash: ['Running', 'a command'],
  Read: ['Reading', 'a file'],
  Edit: ['Editing', 'a file'],
  MultiEdit: ['Editing', 'a file'],
  Write: ['Editing', 'a file'],
  NotebookEdit: ['Editing', 'a file'],
  Grep: ['Searching', 'the code'],
  Glob: ['Searching', 'the code'],
  Agent: ['Started', 'a helper'],
  Task: ['Started', 'a helper'],
  WebSearch: ['Looking', 'on the web'],
  WebFetch: ['Looking', 'on the web'],
  Skill: ['Using', 'a skill'],
  TodoWrite: ['Planning', 'the steps'],
  ScheduleWakeup: ['Waiting', ''],
};

// The newest hidden step, while no line you can see came after it. "Bash — npm test" gives
// "Running a command"; with details on, "Running: npm test".
export function latestStep(entries: ChatLine[], details: boolean): string | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const line = entries[i]!;
    if (line.kind === 'tool') {
      const [name = '', ...rest] = line.text.split(' — ');
      const what = rest.join(' — ').replace(/\s+/g, ' ').trim();
      const [verb, noun] = PLAIN[name] ?? [name, ''];
      if (details && what) return `${verb}: ${what}`;
      return noun ? `${verb} ${noun}` : verb;
    }
    if (line.shown !== false) return null;
  }
  return null;
}

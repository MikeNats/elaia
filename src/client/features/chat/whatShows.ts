import type { ChatLine } from '@/shared';

// An old saved card and the marks that closed it never show, not even with details: they hold
// nothing. The lines around them show as usual.
const NEVER = new Set<ChatLine['kind']>(['approval', 'answered', 'dropped']);

// The agent's text right before one of its own steps: a note on the way, not its answer. The
// newest one shows while the agent works; the others wait behind Show details, with the steps.
function inBetween(entries: ChatLine[], busy: boolean): Set<number> {
  const found = new Set<number>();
  entries.forEach((e, i) => {
    if (e.kind === 'agent' && entries[i + 1]?.kind === 'tool') found.add(i);
  });
  const newest = [...found].at(-1);
  // Nothing you can see came after it: it says what the agent is doing now.
  const now = newest !== undefined && entries.slice(newest + 1).every((e) => !e.shown);
  if (busy && now) found.delete(newest);
  return found;
}

export function onScreen(entries: ChatLine[], details: boolean, busy: boolean) {
  const folded = inBetween(entries, busy);
  const listed = entries.flatMap((e, i) => (NEVER.has(e.kind) ? [] : [{ e, i }]));
  const shown = listed.filter(({ e, i }) => e.shown && !folded.has(i));
  return {
    hidden: listed.length - shown.length,
    visible: (details ? listed : shown).map(({ e }) => e),
  };
}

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

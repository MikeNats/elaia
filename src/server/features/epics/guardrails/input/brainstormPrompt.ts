import type { Epic } from '@/server/store/guardrails/output/epicSchema';

// The epic chat's first turn: talk it through with you. No tickets until you say so.
export function brainstormPrompt(epic: Epic): string {
  const sources =
    epic.sources.length > 0 ? `Sources: ${epic.sources.join(', ')}` : 'No source files.';
  return [
    `Brainstorm this epic with me, "${epic.title}", before any tickets.`,
    `Goal: ${epic.goal}`,
    `Brief: ${epic.brief || epic.goal}`,
    sources,
    '',
    'Read what you need in the code. Then answer the questions in the brief, and ask me yours,',
    'one at a time. Do not write tickets into epic.json, do not start helpers to review a cut,',
    'and change no code. I press Cut the tickets when I am ready; only then are tickets cut.',
  ].join('\n');
}

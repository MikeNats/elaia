import type { ChatLine } from '@/shared';

// The last shown lines a fresh agent gets.
export const TAIL = 20;
// Claude reads a hook's text in full only up to 10,000 characters; past that, a 2,000 preview.
export const HOOK_MAX = 9_000;
// One old message in a cut-down thread.
const ENTRY_MAX = 400;

// The thread under `max` characters: each old message cut short, the oldest dropped first.
export function fitHistory(
  tail: ChatLine[],
  prompt: (kept: ChatLine[]) => string,
  max: number,
): string {
  const short = tail.map((e) => ({ ...e, text: e.text.slice(0, ENTRY_MAX) }));
  for (let keep = short.length; keep > 0; keep--) {
    const text = prompt(short.slice(short.length - keep));
    if (text.length <= max) return text;
  }
  return prompt([]).slice(0, max);
}

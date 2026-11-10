const TRIES = 3;
const BETWEEN_TRIES_MS = 5 * 60_000;

// Elaia wakes a stopped ticket's chat by itself at most 3 times, 5 minutes apart: a stop the chat
// cannot fix never runs it again and again.
export function triesUsedUp(tries: number, lastAt: string, nowMs: number): boolean {
  const tooSoon = nowMs - Date.parse(lastAt) < BETWEEN_TRIES_MS;
  return tries >= TRIES || tooSoon;
}

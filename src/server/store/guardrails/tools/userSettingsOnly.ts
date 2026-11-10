import type { ConfigSource } from '@/server/store/settings';

// Your User value for a setting, or its default. Every setting names a program, a command or a
// permission, so a repo's own value never counts.
export function userValue(c: ConfigSource, key: string): unknown {
  const seen = c.inspect(key);
  return OWN_PICK_ONLY.has(key) ? seen?.globalValue : (seen?.globalValue ?? seen?.defaultValue);
}

// Not set means you never picked: Elaia looks at what this machine has (whichAgent).
const OWN_PICK_ONLY = new Set(['chatAgent']);

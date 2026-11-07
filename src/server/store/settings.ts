import { SettingsSchema, type Settings } from './inMemory';

// The part of a VS Code configuration that settingsFrom reads. Tests pass a fake.
export interface ConfigSource {
  inspect(key: string): { defaultValue?: unknown; globalValue?: unknown } | undefined;
}

// Your User value for a setting, or its default. Every setting names a program, a command or a
// permission, so a repo's own value never counts.
function userValue(c: ConfigSource, key: string): unknown {
  const seen = c.inspect(key);
  return OWN_PICK_ONLY.has(key) ? seen?.globalValue : (seen?.globalValue ?? seen?.defaultValue);
}

// Not set means you never picked: Elaia looks at what this machine has (whichAgent).
const OWN_PICK_ONLY = new Set(['chatAgent']);

// Reads Elaia's settings. A wrong value throws with the setting's name, so you know what to fix.
export function settingsFrom(c: ConfigSource): Settings {
  const raw = Object.fromEntries(
    Object.keys(SettingsSchema.shape).map((key) => [key, userValue(c, key)]),
  );
  const parsed = SettingsSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const where = parsed.error.issues
    .map((i) => `elaia.${i.path.join('.')}: ${i.message}`)
    .join('; ');
  throw new Error(
    `Elaia settings are not valid — ${where}. Fix them in Settings, then reload the window.`,
  );
}

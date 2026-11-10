import { z } from 'zod';
import { PluginEntrySchema } from '@/server/services/workflow/pluginWorkflow';
import { userValue } from '@/server/store/guardrails/tools/userSettingsOnly';

// Checked when Elaia starts: a wrong setting stops it there, not on some later click.
export const SettingsSchema = z.object({
  // Workflow tool plugins from your User settings. An entry with the id of a plugin saved on this
  // machine changes that one.
  plugins: z.array(PluginEntrySchema).default([]),
  // The workflow tool to try last: its plugin command, and how you install it when this machine
  // does not have that command (Elaia only shows it). Your User value, or Elaia's default.
  defaultWorkflow: z.object({ plugin: z.string().min(1), install: z.string() }).optional(),
  claudePath: z.string().min(1),
  allowedTools: z.array(z.string()),
  // Which agent answers the chats. Missing: Claude. Copilot runs through ACP (agents/acp).
  chatAgent: z.enum(['claude', 'copilot']).optional(),
  copilotPath: z.string().min(1).optional(),
  // Saves each chat's full log in the repo's .elaia/debug/, for a later review.
  debugMode: z.boolean().optional(),
});
export type Settings = z.infer<typeof SettingsSchema>;

// The part of a VS Code configuration that settingsFrom reads. Tests pass a fake.
export interface ConfigSource {
  inspect(key: string): { defaultValue?: unknown; globalValue?: unknown } | undefined;
}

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

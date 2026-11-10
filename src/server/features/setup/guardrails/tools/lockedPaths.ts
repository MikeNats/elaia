import type { PluginCommand } from '@/server/services/workflow/connect';
import type { AppState } from '@/server/store/inMemory';
import { ownPaths } from '@/server/features/chats/guardrails/tools/ownPaths';

// The agents a plugin starts (a coder, say) must not write these either: its tool locks them.
export function withLockedPaths(app: AppState, plugins: PluginCommand[]): PluginCommand[] {
  const locked = JSON.stringify(ownPaths(app));
  return plugins.map((p) => ({ ...p, env: { ...p.env, ELAIA_LOCKED_PATHS: locked } }));
}

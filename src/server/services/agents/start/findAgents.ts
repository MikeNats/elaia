import { accessSync, constants, statSync } from 'node:fs';
import path from 'node:path';
import type { Settings } from '@/server/store/settings';

export const AGENTS = ['claude', 'copilot'] as const;
export type AgentName = (typeof AGENTS)[number];

// A program that can run: a full path, or a name in one of PATH's folders.
export function runnable(command: string, envPath = process.env.PATH ?? ''): boolean {
  const places = command.includes(path.sep)
    ? [command]
    : envPath
        .split(path.delimiter)
        .filter(Boolean)
        .map((dir) => path.join(dir, command));
  return places.some((file) => {
    try {
      accessSync(file, constants.X_OK);
      return statSync(file).isFile();
    } catch {
      return false;
    }
  });
}

// The agents this machine has, by the commands in your settings.
export function findAgents(
  s: Pick<Settings, 'claudePath' | 'copilotPath'>,
  envPath = process.env.PATH ?? '',
): AgentName[] {
  const commands: Record<AgentName, string> = {
    claude: s.claudePath,
    copilot: s.copilotPath ?? 'copilot',
  };
  return AGENTS.filter((agent) => runnable(commands[agent], envPath));
}

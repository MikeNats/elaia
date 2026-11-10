import { execFileSync } from 'node:child_process';
import { cleanEnv } from '@/server/services/agents/start/runOnce';

export interface Choice {
  id: string;
  label: string;
}
export interface CopilotChoices {
  models: Choice[];
  efforts: Choice[];
}

// "default" sends no flag: Copilot picks.
const DEFAULT: Choice = { id: 'default', label: 'Default' };
const EFFORT_LABELS: Record<string, string> = { xhigh: 'Extra high' };
const labelOf = (id: string) => EFFORT_LABELS[id] ?? id[0]!.toUpperCase() + id.slice(1);

// The models of the `model` setting in `copilot help config`. Its list ends at a blank line.
export function modelsOf(helpConfig: string): Choice[] {
  const at = helpConfig.search(/^ {2}`model`:/m);
  if (at < 0) return [];
  const block = helpConfig.slice(at).split(/\n\s*\n/)[0] ?? '';
  const ids = [...block.matchAll(/^ {4}- "([^"]+)"$/gm)].map((m) => m[1]!);
  return ids.length > 0 ? [DEFAULT, ...ids.map((id) => ({ id, label: id }))] : [];
}

// The levels of `--reasoning-effort` in `copilot --help`.
export function effortsOf(help: string): Choice[] {
  const values = /--reasoning-effort <level>[\s\S]*?\[possible values: ([^\]]+)\]/.exec(help)?.[1];
  const ids = values?.split(',').map((v) => v.trim()) ?? [];
  return ids.length > 0 ? [DEFAULT, ...ids.map((id) => ({ id, label: labelOf(id) }))] : [];
}

// Copilot's own lists, from its help (about 0.5 s). A help it cannot run or read: no list.
export function readCopilotChoices(bin: string): CopilotChoices {
  const help = (args: string[]) => {
    try {
      const options = { encoding: 'utf8' as const, timeout: 10_000, env: cleanEnv() };
      return execFileSync(bin, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch {
      return '';
    }
  };
  return { models: modelsOf(help(['help', 'config'])), efforts: effortsOf(help(['--help'])) };
}

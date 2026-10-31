import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseClaudeLine } from '@/server/services/agents';
import { startProcess } from '@/server/services/agents/run';
import { mapPrompt, readMap } from '@/server/features/inspect/code';
import type { ChatRef } from '@/shared';
import { ticketOf } from '../chats/reply/whichAgent';
import { showInspect } from './view';
import { ASK } from '../chats/reply/planLimits';
import type { AppState } from '../../store/types';

const MAP_TIMEOUT_MS = 120_000;

// A file of the project, or empty: never one outside it.
function readInside(project: string, file: string | null): string {
  if (!file) return '';
  const full = path.resolve(project, file);
  if (!full.startsWith(project + path.sep)) return '';
  try {
    return readFileSync(full, 'utf8');
  } catch {
    return '';
  }
}

// Asks Claude once, with no tools and no project files. Empty when it fails.
async function askOnce(app: AppState, prompt: string): Promise<string> {
  const said: string[] = [];
  const run = startProcess({
    command: app.deps.settings().claudePath,
    args: ASK,
    cwd: tmpdir(),
    input: prompt,
    onLine(line) {
      for (const e of parseClaudeLine(line)) if (e.kind === 'text') said.push(e.text);
    },
  });
  const timer = setTimeout(() => run.stop(), MAP_TIMEOUT_MS);
  const ended = await run.done;
  clearTimeout(timer);
  return ended.code === 0 ? said.join('\n') : '';
}

// The map, made once from the ticket's spec and plan. It stays empty when there are none.
export async function buildMap(app: AppState, ref: ChatRef): Promise<void> {
  const ticket = ticketOf(app, ref);
  if (!ticket) return;
  const spec = readInside(ref.project, ticket.specPath);
  const plan = readInside(ref.project, ticket.planPath);
  if (!spec && !plan) return;
  const map = readMap(await askOnce(app, mapPrompt(spec, plan)));
  if (!map) return;
  app.deps.store.inspect.update(ref, () => ({ map }));
  showInspect(app, ref);
}

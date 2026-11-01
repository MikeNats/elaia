import { parseClaudeLine } from '@/server/services/agents';
import { startProcess } from '@/server/services/agents/run';
import { postScreenState } from '../addLines';
import type { AppState } from '../../../store/types';

// Claude's first line lists its slash commands; it comes before any answer, so Elaia stops it
// there. A small model and no tools, in case it gets further.
const ARGS = [
  '-p',
  '--output-format',
  'stream-json',
  '--verbose',
  '--model',
  'haiku',
  '--tools',
  '',
];
const GIVE_UP_MS = 20_000;

// A project whose / list Elaia does not know yet: Claude names its commands, once.
export async function learnCommands(app: AppState, project: string): Promise<void> {
  const s = app.deps.settings();
  if (s.agent !== 'claude' || app.slashCommands.has(project)) return;
  if (app.learningCommands.has(project)) return;
  app.learningCommands.add(project);
  try {
    const run = startProcess({
      command: s.claudePath,
      args: ARGS,
      cwd: project,
      input: 'ok',
      onLine(line) {
        const init = parseClaudeLine(line).find((e) => e.kind === 'init');
        if (!init || init.kind !== 'init') return;
        run.stop();
        if (init.slashCommands.length === 0 || app.slashCommands.has(project)) return;
        app.slashCommands.set(project, init.slashCommands);
        app.deps.store.commands.write(project, init.slashCommands);
        postScreenState(app);
      },
    });
    const timer = setTimeout(() => run.stop(), GIVE_UP_MS);
    await run.done;
    clearTimeout(timer);
  } finally {
    app.learningCommands.delete(project);
  }
}

import { asClaudeReads, EDIT_TOOLS, safeToAllow } from '@/agents';
import type { ThreadEntry, ThreadRef } from '@/shared';
import { coderWorking } from './agent';
import { toAgent } from './toAgent';
import { record } from './record';
import type { AppState } from './types';

const chatEntry = (app: AppState, kind: ThreadEntry['kind'], text: string): ThreadEntry => ({
  at: app.deps.now(),
  kind,
  text,
  shown: true,
  source: 'chat',
});

// An edit rule anywhere in the joined rules, read as Claude reads them: `Edit`, or `Edit(...)`
// for some files.
const hasEditRule = (rules: string) =>
  asClaudeReads(rules).some((piece) =>
    (EDIT_TOOLS as readonly string[]).includes(piece.split('(')[0] ?? ''),
  );

// You allowed a tool the agent was refused. Remember it for this thread, and let it carry on.
export async function allow(app: AppState, ref: ThreadRef, rule: string): Promise<void> {
  // A rule Claude would read as more than you saw (a bare `Bash` after a `)`) is never kept.
  if (!safeToAllow(rule)) {
    record(app, ref, [
      chatEntry(app, 'error', "Elaia can't allow this: Claude would read it as more rules."),
    ]);
    return;
  }
  if (coderWorking(app, ref) && !hasEditRule(rule)) {
    app.deps.store.sessions.allow(ref, rule);
    record(app, ref, [
      chatEntry(app, 'you', `Allowed ${rule}.`),
      chatEntry(
        app,
        'progress',
        'Saved. While the coder works this chat can only read, so it applies once the coder finishes.',
      ),
    ]);
    return;
  }
  if (coderWorking(app, ref)) {
    record(app, ref, [
      chatEntry(app, 'you', `Allowed ${rule}.`),
      chatEntry(
        app,
        'error',
        'Edits stay blocked while the coder works in this ticket. Allow it again once the coder has finished.',
      ),
    ]);
    return;
  }
  app.deps.store.sessions.allow(ref, rule);
  await toAgent(app, ref, `Allowed ${rule}. Please continue.`);
}

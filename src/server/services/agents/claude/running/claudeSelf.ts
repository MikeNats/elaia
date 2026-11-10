import type { SpawnSpec } from '../start/oneClaudePerChat';

// What claude says of itself (CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS=1): its state, or how many
// background jobs still run. These lines are for Elaia only, never a turn's.
export type SelfNews = { state: string; session: string } | { jobs: number };

const SELF = /"subtype":\s*"(session_state_changed|background_tasks_changed)"/;

export function newsOf(raw: string): SelfNews | null {
  if (!SELF.test(raw)) return null;
  let line: { type?: unknown; subtype?: unknown; state?: unknown; session_id?: unknown };
  try {
    line = JSON.parse(raw) as typeof line & { tasks?: unknown };
  } catch {
    return null;
  }
  if (line.type !== 'system') return null;
  if (line.subtype === 'background_tasks_changed') {
    const tasks = (line as { tasks?: unknown }).tasks;
    return { jobs: Array.isArray(tasks) ? tasks.length : 0 };
  }
  if (typeof line.state !== 'string') return null;
  return { state: line.state, session: typeof line.session_id === 'string' ? line.session_id : '' };
}

// Claude's own word on itself. It works while it says `running`, or while a job of its own runs.
// An old claude says nothing: it never counts as working, as before.
export function claudeSelf() {
  const self = { state: '', jobs: 0, session: '', tries: 0 };
  const working = () => self.state === 'running' || self.jobs > 0;
  return {
    working,
    // True when this news changed whether it works.
    hear(news: SelfNews): boolean {
      const was = working();
      if ('jobs' in news) self.jobs = news.jobs;
      else {
        self.state = news.state;
        self.session = news.session || self.session;
        // A turn ended: the next one may go on once again.
        if (news.state === 'idle') self.tries = 0;
      }
      return working() !== was;
    },
    // It died in a turn (its session known), and was not started again in that turn yet.
    mayGoOn: () => self.state === 'running' && self.session !== '' && self.tries === 0,
    // The same session again. Its old jobs died with it.
    goOn(spec: SpawnSpec): SpawnSpec {
      self.tries += 1;
      self.jobs = 0;
      return goOnSpec(spec, self.session);
    },
  };
}

// Claude started again in its session, with its own way to go on with the turn it was cut in.
export function goOnSpec(spec: SpawnSpec, session: string): SpawnSpec {
  const args = spec.args.filter((a, i) => a !== '--resume' && spec.args[i - 1] !== '--resume');
  const env = { ...spec.env, CLAUDE_CODE_RESUME_INTERRUPTED_TURN: '1' };
  return { ...spec, args: [...args, '--resume', session], env };
}

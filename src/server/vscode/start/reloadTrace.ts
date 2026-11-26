import { appendFileSync } from 'node:fs';

// TEMPORARY: notes what the Elaia tab does across reloads, to find why it needs two. Remove after.
export function reloadTrace(what: string): void {
  try {
    appendFileSync(
      '/tmp/elaia-trace/events.log',
      `${new Date().toISOString()} pid=${process.pid} ${what}\n`,
    );
  } catch {
    // Tracing never breaks Elaia.
  }
}

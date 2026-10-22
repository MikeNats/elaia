import { createHash } from 'node:crypto';
import type { InspectFile, InspectSaved } from '@/shared';

// A moment keeps a short diff of each file: enough to look back, small enough to keep many.
const MOMENT_FILES = 8;
const MOMENT_LINES = 200;

const fingerprint = (f: InspectFile) =>
  createHash('sha1').update(JSON.stringify(f.lines)).digest('hex').slice(0, 12);

export const fingerprints = (files: InspectFile[]) =>
  Object.fromEntries(files.map((f) => [f.path, fingerprint(f)]));

export interface Moment {
  label: string;
  files: InspectFile[];
}

// A key moment: a new commit, or a file the ticket changes for the first time. Edits to files seen
// wait for the next moment, which then shows everything since the last one.
export function momentNow(
  saved: Pick<InspectSaved, 'seen' | 'head'>,
  files: InspectFile[],
  commits: string[],
): Moment | null {
  const fresh = files.filter((f) => !(f.path in saved.seen));
  if (commits.length === 0 && fresh.length === 0) return null;
  const changed = files.filter((f) => saved.seen[f.path] !== fingerprint(f));
  const label =
    commits.length > 0
      ? `Commit: ${commits.at(-1)}`
      : `First change in ${fresh.map((f) => f.path).join(', ')}`;
  const short = changed
    .slice(0, MOMENT_FILES)
    .map((f) =>
      f.lines.length > MOMENT_LINES
        ? { ...f, lines: f.lines.slice(0, MOMENT_LINES), cut: true }
        : f,
    );
  return { label, files: short };
}

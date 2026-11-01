import { realpathSync } from 'node:fs';
import path from 'node:path';

// A file inside the project folder, or null: a button may open only the project's own files.
export function insideProject(project: string, rel: string): string | null {
  if (path.isAbsolute(rel)) return null;
  try {
    const root = realpathSync(project);
    const full = realpathSync(path.join(root, rel));
    return full.startsWith(root + path.sep) ? full : null;
  } catch {
    return null;
  }
}

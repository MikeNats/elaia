import path from 'node:path';
import { existsSync, realpathSync } from 'node:fs';

// A docs folder counts only when no link sits between the project and it: every chat may read
// these docs without asking, and a link could point anywhere. The project itself may be a link.
export function insideProject(project: string, dir: string): boolean {
  if (!existsSync(dir)) return false;
  const rel = path.relative(project, dir);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return false;
  return realpathSync(dir) === path.join(realpathSync(project), rel);
}

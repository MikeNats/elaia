import path from 'node:path';
import { realpathSync } from 'node:fs';
import { elaiaDocs } from '@/server/store/inRepo/epics';
import type { MemoryProject } from '@/server/services/memory/search';
import { insideProject } from '@/server/services/memory/guardrails/tools/insideProject';

// Why `elaia show` will not read this file, or null when it may.
export function notInDocs(project: MemoryProject, file: string): string | null {
  // Every chat may run this without asking, so it reads only the docs that recall searches.
  // Real paths, so a link inside docs/ cannot point outside.
  const allowed = [project.docsDir, elaiaDocs(project.path)].filter((r): r is string => r !== null);
  const roots = allowed.filter((r) => insideProject(project.path, r));
  const real = realpathSync(file);
  if (!roots.some((root) => real.startsWith(`${realpathSync(root)}${path.sep}`))) {
    const names = allowed.map((root) => `${path.relative(project.path, root)}/`);
    return `elaia show reads only files under ${names.join(' or ')}.`;
  }
  return null;
}

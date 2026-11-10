import path from 'node:path';
import { existsSync } from 'node:fs';

// Files dropped on the main chat, for its agent to read: 15 MB each at most.
export const MAX_BYTES = 15 * 1024 * 1024;

// A name that is safe on disk and does not overwrite a file already there.
export function freeName(dir: string, name: string): string {
  const safe = path.basename(name).replace(/[^\w.\- ]/g, '_') || 'file';
  const { name: stem, ext } = path.parse(safe);
  let candidate = safe;
  for (let n = 2; existsSync(path.join(dir, candidate)); n++) candidate = `${stem}-${n}${ext}`;
  return candidate;
}

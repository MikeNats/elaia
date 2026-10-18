import { statSync } from 'node:fs';

// When a ticket's plan was last written: a file with something in it. Null while there is none.
// The bar and the plan card both ask this, so they never disagree about Start.
export function planTime(file: string): number | null {
  try {
    const stat = statSync(file);
    return stat.isFile() && stat.size > 0 ? stat.mtimeMs : null;
  } catch {
    return null;
  }
}

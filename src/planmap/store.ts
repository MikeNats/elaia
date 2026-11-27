import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PlanMapSchema, type PlanMap } from '@/shared/planMap/shape';

// Maps live in the .git folder every worktree shares: never committed, never in a diff.
export const mapsDir = (common: string): string => path.join(common, 'planmap');

export const mapFile = (common: string, fingerprint: string): string =>
  path.join(mapsDir(common), `${fingerprint}.json`);

// One file per version of a plan, so two tickets never write the same file. The rename is one
// step: nobody reads a half-written map.
export function saveMap(common: string, map: PlanMap): string {
  const dir = mapsDir(common);
  mkdirSync(dir, { recursive: true });
  const file = mapFile(common, map.madeFrom.fingerprint);
  const temp = path.join(dir, `.${process.pid}-${randomBytes(4).toString('hex')}.tmp`);
  writeFileSync(temp, `${JSON.stringify(map, null, 2)}\n`);
  renameSync(temp, file);
  return file;
}

export function loadMap(common: string, fingerprint: string): PlanMap | null {
  const file = mapFile(common, fingerprint);
  if (!existsSync(file)) return null;
  try {
    const parsed = PlanMapSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

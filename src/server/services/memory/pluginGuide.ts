import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ONLINE = 'https://github.com/MikeNats/elaia/blob/main/docs/build-a-plugin.md';

// `elaia plugin-guide`: the guide that ships with this Elaia, so an agent reads the contract of
// the version installed. `dir`: the folder of the command, `dist/` in the extension.
export function pluginGuide(dir: string): string {
  const file = path.join(dir, '..', 'docs', 'build-a-plugin.md');
  if (existsSync(file)) return readFileSync(file, 'utf8');
  return `The guide is not in this Elaia. Read it online: ${ONLINE}`;
}

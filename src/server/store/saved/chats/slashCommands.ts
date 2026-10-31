import path from 'node:path';
import { z } from 'zod';
import { readJson, writeJson } from '../jsonFiles';
import { projectKey } from '../folderNames';

// The agent's slash commands per project, as its last turn listed them. Kept, so the / menu
// works after a reload, before any new message.
export function commandsStore(root: string) {
  const file = (project: string) => path.join(root, 'commands', `${projectKey(project)}.json`);
  return {
    read: (project: string): string[] | null =>
      readJson(file(project), z.array(z.string()).nullable(), null),
    write: (project: string, list: string[]) => writeJson(file(project), list),
  };
}

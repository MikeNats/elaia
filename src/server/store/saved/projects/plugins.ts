import path from 'node:path';
import { z } from 'zod';
import { readJson, writeJson } from '../jsonFiles';

// The workflow tool plugins you gave Elaia in a chat, on this machine. Elaia adds one only for
// your typed line. Chats are denied writes here, but that is no sandbox: code they run still can.
const SavedPluginSchema = z.object({
  id: z.string().min(1),
  command: z.string().min(1),
  args: z.array(z.string()).default([]),
  env: z.record(z.string(), z.string()).default({}),
});
export type SavedPlugin = z.infer<typeof SavedPluginSchema>;

export function pluginsStore(root: string) {
  const file = path.join(root, 'plugins.json');
  const list = (): SavedPlugin[] => readJson(file, z.array(SavedPluginSchema), []);
  return {
    list,
    // A plugin with the same id is replaced: you gave it a new command.
    add: (plugin: SavedPlugin) =>
      writeJson(file, [...list().filter((p) => p.id !== plugin.id), plugin]),
  };
}

import path from 'node:path';
import { z } from 'zod';
import { readJson } from '../jsonFiles';

// Workflow tool plugins saved on this machine by an older Elaia, which took them typed in a chat.
// Nothing adds one now; the list is still read. Chats are denied writes here.
const SavedPluginSchema = z.object({
  id: z.string().min(1),
  command: z.string().min(1),
  args: z.array(z.string()).default([]),
  env: z.record(z.string(), z.string()).default({}),
});
export type SavedPlugin = z.infer<typeof SavedPluginSchema>;

export function pluginsStore(root: string) {
  const file = path.join(root, 'plugins.json');
  return { list: (): SavedPlugin[] => readJson(file, z.array(SavedPluginSchema), []) };
}

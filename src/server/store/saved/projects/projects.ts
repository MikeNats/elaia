import path from 'node:path';
import { z } from 'zod';
import { readJson, writeJson } from '../jsonFiles';

const ProjectEntrySchema = z.object({
  path: z.string(),
  name: z.string(),
  // The workflow tool plugin this project uses, and its docs folder (relative), once known.
  tool: z.string().nullable().default(null),
  docsDir: z.string().nullable().default(null),
  // Elaia waits for your pick: set when you add a project. An entry with no tool waits too.
  ask: z.boolean().default(false),
});
export type ProjectEntry = z.infer<typeof ProjectEntrySchema>;
const ListSchema = z.array(ProjectEntrySchema);

export function projectsStore(root: string) {
  const file = path.join(root, 'projects.json');
  const list = (): ProjectEntry[] => readJson(file, ListSchema, []);
  return {
    list,
    get: (projectPath: string): ProjectEntry | null =>
      list().find((p) => p.path === projectPath) ?? null,
    add(projectPath: string): ProjectEntry {
      const current = list();
      const known = current.find((p) => p.path === projectPath);
      if (known) return known;
      const name = path.basename(projectPath);
      const entry = { path: projectPath, name, tool: null, docsDir: null, ask: true };
      writeJson(file, [...current, entry]);
      return entry;
    },
    // The tool you picked for a project, with its docs folder (for the `elaia` command).
    setTool(projectPath: string, tool: string, docsDir: string | null): void {
      writeJson(
        file,
        list().map((p) => (p.path === projectPath ? { ...p, tool, docsDir, ask: false } : p)),
      );
    },
    remove(projectPath: string): void {
      writeJson(
        file,
        list().filter((p) => p.path !== projectPath),
      );
    },
  };
}

import path from 'node:path';
import { z } from 'zod';
import { readJson, writeJson } from './files';

const ProjectEntrySchema = z.object({
  path: z.string(),
  name: z.string(),
  // The workflow tool plugin this project uses, and its docs folder (relative), once known.
  tool: z.string().nullable().default(null),
  docsDir: z.string().nullable().default(null),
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
      const entry = {
        path: projectPath,
        name: path.basename(projectPath),
        tool: null,
        docsDir: null,
      };
      const current = list();
      if (!current.some((p) => p.path === projectPath)) writeJson(file, [...current, entry]);
      return entry;
    },
    // The tool you picked for a project, with its docs folder (for the `elaia` command).
    setTool(projectPath: string, tool: string, docsDir: string | null): void {
      writeJson(
        file,
        list().map((p) => (p.path === projectPath ? { ...p, tool, docsDir } : p)),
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

import path from 'node:path';
import { z } from 'zod';
import { APPROVALS, TICKET_STATES } from '@/server/store/guardrails/output/epicSchema';
import { chatKey, type ChatRef } from '@/shared';
import { readJson, writeJson, projectKey } from './files';

const ProjectEntrySchema = z.object({
  path: z.string(),
  name: z.string(),
  // The workflow tool plugin this project uses, and its docs folder (relative), once found.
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
      const current = list();
      const known = current.find((p) => p.path === projectPath);
      if (known) return known;
      const name = path.basename(projectPath);
      const entry = { path: projectPath, name, tool: null, docsDir: null };
      writeJson(file, [...current, entry]);
      return entry;
    },
    // The tool found for a project, with its docs folder (for the `elaia` command).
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

// Your epic approvals, kept here and not in the repo: an agent or a commit can write epic.json,
// but in Elaia only the Approve button writes this file (chats are denied writes to the store).
const ApprovalSchema = z.object({
  approval: z.enum(APPROVALS),
  // The plan you approved (planHash). A changed plan needs a new approval.
  plan: z.string(),
  at: z.string(),
});
export type SavedApproval = z.infer<typeof ApprovalSchema>;
const FileSchema = z.record(z.string(), ApprovalSchema);

export function approvalsStore(root: string) {
  const file = path.join(root, 'approvals.json');
  const key = (project: string, slug: string) => `${project}::${slug}`;
  const all = () => readJson(file, FileSchema, {});
  return {
    get: (project: string, slug: string): SavedApproval | null => all()[key(project, slug)] ?? null,
    set: (project: string, slug: string, value: SavedApproval) =>
      writeJson(file, { ...all(), [key(project, slug)]: value }),
  };
}

// Which real ticket each epic ticket became, and how far it is, by ticket key. Kept here for the
// same reason: a chat that rewrote epic.json once wiped them, and Elaia made a second ticket.
const LinkSchema = z.object({ ticketId: z.string(), state: z.enum(TICKET_STATES) });
export type SavedLink = z.infer<typeof LinkSchema>;
export type SavedLinks = Record<string, SavedLink>;
const LinksFileSchema = z.record(z.string(), z.record(z.string(), LinkSchema));

export function linksStore(root: string) {
  const file = path.join(root, 'links.json');
  const key = (project: string, slug: string) => `${project}::${slug}`;
  const all = () => readJson(file, LinksFileSchema, {});
  return {
    get: (project: string, slug: string): SavedLinks | null => all()[key(project, slug)] ?? null,
    set: (project: string, slug: string, links: SavedLinks) =>
      writeJson(file, { ...all(), [key(project, slug)]: links }),
  };
}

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

const PublishedSchema = z.array(z.string());

// Threads already written into their repo. Written once, never again.
export function publishedStore(root: string) {
  const file = path.join(root, 'published.json');
  const list = () => readJson(file, PublishedSchema, []);
  return {
    has: (ref: ChatRef) => list().includes(chatKey(ref)),
    mark: (ref: ChatRef) => writeJson(file, [...new Set([...list(), chatKey(ref)])]),
  };
}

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

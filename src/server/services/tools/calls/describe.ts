import { z } from 'zod';
import { isSafeName } from '@/shared';

// What a plugin says about itself, once: names, folders, rules. Paths are relative to a project.
// An older plugin sends more (its block rules): extra fields are dropped, and it still loads.
// A plugin's id. Never `none`: an older Elaia saved that for a project with no workflow tool.
export const PluginIdSchema = z
  .string()
  .refine(isSafeName, 'not a safe id: use letters, digits, dots, dashes and underscores')
  .refine((id) => id !== 'none', 'none is kept for a project with no workflow tool');

export const DescribeSchema = z.object({
  id: PluginIdSchema,
  name: z.string().min(1),
  // Where the tool writes when a ticket moves, so Elaia can watch it; null to rely on the timer.
  watch: z.object({ dir: z.string(), files: z.string() }).nullable(),
  docsDir: z.string(),
  // The tool's own commands the chats may run without asking (Claude permission rules).
  allowedTools: z.array(z.string()),
  // Told to every chat, and to the main chat about one ticket or many.
  chatRules: z.string(),
  newTicketRules: z.string(),
  // Where the planning chat writes a ticket's plan; {id} stands for the ticket.
  planFile: z.string(),
  // The tool's own steps, in order, with plain labels: the right panel draws them. Optional.
  stages: z.array(z.object({ id: z.string().min(1), label: z.string().min(1) })).default([]),
});
export type PluginInfo = z.infer<typeof DescribeSchema>;

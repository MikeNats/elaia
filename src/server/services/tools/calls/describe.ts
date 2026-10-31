import { z } from 'zod';
import { isSafeName } from '@/shared';

// What a plugin says about itself, once: names, folders, rules. Paths are relative to a project.
// A plugin's id. Never `none`: a project saves that when you pick no workflow tool.
export const PluginIdSchema = z
  .string()
  .refine(isSafeName, 'not a safe id: use letters, digits, dots, dashes and underscores')
  .refine((id) => id !== 'none', 'none is kept for the pick of no workflow tool');

export const DescribeSchema = z.object({
  id: PluginIdSchema,
  name: z.string().min(1),
  // Where the tool writes when a ticket moves, so Elaia can watch it; null to rely on the timer.
  watch: z.object({ dir: z.string(), files: z.string() }).nullable(),
  worktreesDir: z.string(),
  docsDir: z.string(),
  // No chat may edit these. The second list is locked in ticket and epic chats only.
  lockedFiles: z.array(z.string()),
  lockedOutsideMain: z.array(z.string()),
  // The tool's own commands the chats may run without asking (Claude permission rules).
  allowedTools: z.array(z.string()),
  // Commands to block (Claude permission rules). In otherTicket, {id} stands for another ticket.
  blocked: z.object({
    planning: z.array(z.string()),
    creating: z.array(z.string()),
    shared: z.array(z.string()),
    pushing: z.array(z.string()),
    // Commands that move a ticket on: only the turn the Build button starts may run them.
    building: z.array(z.string()).default([]),
    // Commands that end a ticket: no chat runs them; Elaia's Close and Cancel do, through the plugin.
    closing: z.array(z.string()).default([]),
    otherTicket: z.array(z.string()),
  }),
  // Told to every chat, and to the main chat about one ticket or many.
  chatRules: z.string(),
  newTicketRules: z.string(),
  // Where the planning chat writes a ticket's plan; {id} stands for the ticket.
  planFile: z.string(),
  // The tool's own steps, in order, with plain labels: the right panel draws them. Optional.
  stages: z.array(z.object({ id: z.string().min(1), label: z.string().min(1) })).default([]),
});
export type PluginInfo = z.infer<typeof DescribeSchema>;

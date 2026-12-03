import { z } from 'zod';
import { isSafeName } from '@/shared';

// Shapes a workflow tool's plugin sends and gets, besides the ticket itself.

// What a ticket's own chat is told to plan: the ask, and its epic when it has one.
export const TicketBriefSchema = z.object({
  id: z.string(),
  title: z.string(),
  brief: z.string(),
  epic: z.object({ title: z.string(), file: z.string(), sources: z.array(z.string()) }).nullable(),
});
export type TicketBrief = z.infer<typeof TicketBriefSchema>;

// Which ticket a ticket chat belongs to, and where its worktree is.
export const TicketPlaceSchema = z.object({
  id: z.string(),
  title: z.string(),
  worktree: z.string().nullable(),
  branch: z.string().nullable(),
});
export type TicketPlace = z.infer<typeof TicketPlaceSchema>;

export const CommandResultSchema = z.object({
  code: z.number(),
  stdout: z.string(),
  stderr: z.string(),
});
export type CommandResult = z.infer<typeof CommandResultSchema>;

// A plugin's id. Never `none`: an older Elaia saved that for a project with no workflow tool.
export const PluginIdSchema = z
  .string()
  .refine(isSafeName, 'not a safe id: use letters, digits, dots, dashes and underscores')
  .refine((id) => id !== 'none', 'none is kept for a project with no workflow tool');

// What a plugin says about itself, once: names, folders, rules. Paths are relative to a project.
// An older plugin sends more (its block rules): extra fields are dropped, and it still loads.
export const DescribeSchema = z.object({
  id: PluginIdSchema,
  name: z.string().min(1),
  // Where the tool writes when a ticket moves, so Elaia can watch it; null to rely on the timer.
  watch: z.object({ dir: z.string(), files: z.string() }).nullable(),
  docsDir: z.string(),
  // The tool's own commands the chats may run without asking (Claude permission rules).
  allowedTools: z.array(z.string()),
  // Told to every chat: how to run the tool, and how to set up a project.
  chatRules: z.string(),
  // Where the planning chat writes a ticket's plan; {id} stands for the ticket.
  planFile: z.string(),
  // Where the coder runs: outside the chat (the default), or in the ticket's chat itself.
  coder: z.enum(['outside', 'in-chat']).default('outside'),
  // The tool's own steps, in order, with plain labels: the right panel draws them. Optional.
  // `shows`: what that step lists when opened. Elaia reads these facts from the ticket.
  stages: z
    .array(
      z.object({
        id: z.string().min(1),
        label: z.string().min(1),
        shows: z.enum(['commits', 'checks', 'review']).optional(),
        // Drawn only for a ticket at this step, or one that used it. An older plugin sends none.
        optional: z.boolean().optional(),
      }),
    )
    .default([]),
});
export type PluginInfo = z.infer<typeof DescribeSchema>;

// What a tool gives a chat in one folder: MCP servers to start, and Claude hooks (matcher and
// shell command). `readOnly`: servers that only read, so they still work while a coder works.
export const ChatToolsSchema = z.object({
  servers: z.record(z.string(), z.object({ command: z.string(), args: z.array(z.string()) })),
  readOnly: z.array(z.string()),
  hooks: z.array(z.object({ matcher: z.string(), command: z.string() })),
  rules: z.string(),
});
export type ChatTools = z.infer<typeof ChatToolsSchema>;

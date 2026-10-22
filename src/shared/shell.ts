import { z } from 'zod';

const size = z.number().int().min(1).max(2000);

// The terminal at the bottom of the Elaia tab. `project`: the folder a new shell starts in.
export const ShellToHostSchemas = [
  z.strictObject({
    type: z.literal('shell-open'),
    project: z.string().optional(),
    cols: size,
    rows: size,
  }),
  // What you typed or pasted.
  z.strictObject({ type: z.literal('shell-input'), data: z.string().max(1_000_000) }),
  z.strictObject({ type: z.literal('shell-size'), cols: size, rows: size }),
] as const;

// What the shell printed. `replay`: all of it so far, for a page that loaded again.
export type ShellToWebview =
  { type: 'shell-output'; data: string; replay?: boolean } | { type: 'shell-exit' };

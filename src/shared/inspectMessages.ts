import { z } from 'zod';
import { isSafeName } from './thread';

const ticket = { project: z.string(), ticket: z.string().refine(isSafeName, 'not a safe name') };

// Webview → host, for Inspect. The file of a comment must be one the ticket changed.
export const InspectToHostSchemas = [
  z.strictObject({ type: z.literal('inspect'), ...ticket, on: z.boolean() }),
  z.strictObject({
    type: z.literal('inspect-control'),
    ...ticket,
    action: z.enum(['pause', 'continue', 'next']),
  }),
  z.strictObject({
    type: z.literal('inspect-comment'),
    ...ticket,
    file: z.string().min(1).max(500),
    line: z.number().int().min(0),
    text: z.string().trim().min(1).max(4000),
    mode: z.enum(['ask', 'tell']),
  }),
  // Try again: a note for the last moment, after one failed.
  z.strictObject({ type: z.literal('inspect-retry'), ...ticket }),
] as const;

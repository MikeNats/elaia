import { z } from 'zod';

// Inspect: follow a ticket's coder live, and learn why. One switch per ticket chat, off at first.

// One line of a diff. `n`: its number in the new file (a removed line has none). gap: lines skipped.
export const InspectLineSchema = z.object({
  kind: z.enum(['add', 'del', 'same', 'gap']),
  text: z.string(),
  n: z.number().int().optional(),
});
export type InspectLine = z.infer<typeof InspectLineSchema>;

// One changed file. `cut`: too long, so its end is left out.
export const InspectFileSchema = z.object({
  path: z.string(),
  lines: z.array(InspectLineSchema),
  cut: z.boolean().optional(),
});
export type InspectFile = z.infer<typeof InspectFileSchema>;

// A key moment: a new commit, or a first change to a file. Kept, so Back can show it again.
export const InspectMomentSchema = z.object({
  n: z.number().int(),
  at: z.string(),
  label: z.string(),
  files: z.array(InspectFileSchema),
  note: z.string().optional(),
});
export type InspectMoment = z.infer<typeof InspectMomentSchema>;

// Your comment on a code line. ask: Inspect answers. tell: the coder gets it when it goes on.
export const InspectCommentSchema = z.object({
  at: z.string(),
  file: z.string(),
  line: z.number().int(),
  text: z.string(),
  mode: z.enum(['ask', 'tell']),
  // ask: the line it put in the chat, and the agent's answer once it came.
  said: z.string().optional(),
  answer: z.string().optional(),
  // tell: true once the coder got it.
  sent: z.boolean().optional(),
});
export type InspectComment = z.infer<typeof InspectCommentSchema>;

// The map: the feature and its plan steps, each with a business line (if any) and a code line.
export const InspectMapSchema = z.object({
  feature: z.string(),
  business: z.string().nullable(),
  steps: z.array(
    z.object({ title: z.string(), business: z.string().nullable(), code: z.string() }),
  ),
});
export type InspectMap = z.infer<typeof InspectMapSchema>;

// What Elaia keeps per ticket chat.
export const InspectSavedSchema = z.object({
  on: z.boolean().default(false),
  moments: z.array(InspectMomentSchema).default([]),
  comments: z.array(InspectCommentSchema).default([]),
  map: InspectMapSchema.nullable().default(null),
  // The step the coder is on, from the last note (1 = the first step).
  now: z.number().int().nullable().default(null),
  // What the last moment saw: a fingerprint of each file's diff, and the last commit.
  seen: z.record(z.string(), z.string()).default({}),
  head: z.string().default(''),
  // How far the coder's live log was read.
  logAt: z.number().int().default(0),
  // Next was pressed: pause again at the next key moment.
  nextPause: z.boolean().default(false),
});
export type InspectSaved = z.infer<typeof InspectSavedSchema>;

// What the page shows for one ticket chat.
export interface InspectView {
  on: boolean;
  files: InspectFile[];
  // The file written last: "coder is here".
  latest: string | null;
  moments: InspectMoment[];
  comments: InspectComment[];
  map: InspectMap | null;
  now: number | null;
  // What the workflow tool offers: pause and resume, and the coder's live log.
  can: { pause: boolean; log: boolean };
  paused: boolean;
  nextPause: boolean;
  // Why Inspect cannot run in this chat, or null.
  problem: string | null;
}

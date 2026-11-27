import { z } from 'zod';

// The data behind a plan map: what a fresh agent made from one version of a plan.
// Array order is screen order. Nothing that changes while the code is built is kept here.

const Id = z.string().regex(/^[a-z][a-zA-Z0-9-]*$/, 'a short camelCase id');
// A line a person reads: never empty.
const Line = z.string().trim().min(1);

export const AreaSchema = z.object({
  id: Id,
  name: Line,
  path: Line,
  change: z.enum(['new', 'changed', 'used']),
  what: Line,
});

export const NodeSchema = z.object({
  id: Id,
  file: Line,
  // null only for an outside node: a caller that is not part of the app, like an AI agent.
  area: Id.nullable(),
  change: z.enum(['new', 'changed', 'used', 'outside']),
  role: Line,
});

export const LinkSchema = z.object({ from: Id, to: Id, words: z.string().trim() });

export const PartSchema = z.object({ name: Line, what: Line, node: Id });

// n is the plan's own task number: the plan builds in that order, the map lists review order.
export const TaskSchema = z.object({
  n: z.number().int().positive(),
  title: Line,
  why: Line,
  // Empty for a task that changes no file, like a final check or a CI run.
  parts: z.array(PartSchema),
});

export const StepSchema = z.object({ do: Line, why: z.string().trim(), next: z.string().trim() });

export const PlannedSchema = z.object({
  sign: z.enum(['+', '~', '-']),
  name: Line,
  words: z.string().trim(),
});

export const HelpSchema = z.object({
  planned: z.array(PlannedSchema),
  what: Line,
  calledBy: Line,
  steps: z.array(StepSchema).min(1),
  whyThisWay: Line,
  check: z.array(Line).min(1),
});

export const PlanMapSchema = z.object({
  version: z.literal(1),
  kind: z.literal('ticket'),
  id: Line,
  title: Line,
  madeFrom: z.object({
    plan: Line,
    fingerprint: z.string().regex(/^[0-9a-f]{12}$/, '12 hex characters'),
    commit: z.string().regex(/^[0-9a-f]{40}$/, 'a full commit id'),
  }),
  madeAt: Line,
  maker: z.object({ model: Line }),
  areas: z.array(AreaSchema).min(1),
  nodes: z.array(NodeSchema).min(1),
  links: z.array(LinkSchema),
  tasks: z.array(TaskSchema).min(1),
  help: z.record(z.string(), HelpSchema),
  unclear: z.array(z.object({ where: z.string().trim(), question: Line })),
});

export type PlanMap = z.infer<typeof PlanMapSchema>;
export type MapNode = z.infer<typeof NodeSchema>;
export type MapTask = z.infer<typeof TaskSchema>;
export type MapHelp = z.infer<typeof HelpSchema>;

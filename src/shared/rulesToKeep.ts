import { z } from 'zod';
import { isSafeName } from './chatLine';

// A rule the tool learned in a ticket, waiting for your Keep or Drop when you close it.
// `from`: you said it, or an agent proposed it (a guess, so it needs a real look).
export const RuleToKeepSchema = z.object({
  id: z.string().refine(isSafeName, 'not a safe id'),
  text: z.string().min(1),
  from: z.enum(['you', 'agent']),
});
export type RuleToKeep = z.infer<typeof RuleToKeepSchema>;

// A rules card button's value: the rule list's key, then k (keep) or d (drop) per rule. No
// length cap: the press checks it against the rules the card showed.
export const RULE_VALUE = /^([0-9a-f]{8}):([kd]*)$/;

// Your Keep or Drop for each rule the card showed, by id.
export interface RulesChoice {
  keep: string[];
  drop: string[];
}

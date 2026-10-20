import type { ThreadEntry, Ticket } from '@/shared';
import { checksRule, coderRule, hidden, qaRule, stageRule, stepsRule } from './workRules';
import {
  asksRule,
  closeRule,
  prRule,
  pushedRule,
  readyRule,
  reviewRule,
  waitsRule,
} from './resultRules';

// In the order things happen: the work, its checks and review, then what you do next.
const RULES = [
  stageRule,
  coderRule,
  stepsRule,
  checksRule,
  qaRule,
  reviewRule,
  prRule,
  pushedRule,
  readyRule,
  asksRule,
  waitsRule,
  closeRule,
];

// What changed in one ticket since we last looked, as thread entries. The first time a ticket
// is seen, it is also checked for "needs you" or "ready", so a blocked ticket is never silent.
export function diffTicket(old: Ticket | undefined, now: Ticket, at: string): ThreadEntry[] {
  if (old) return RULES.flatMap((rule) => rule(old, now, at));
  const unseen: Ticket = { ...now, stage: 'new', waitsForYou: null, asks: null };
  return [
    hidden(at, 'progress', `Ticket found — ${now.summary}`),
    ...readyRule(unseen, now, at),
    ...asksRule(unseen, now, at),
    ...waitsRule(unseen, now, at),
  ];
}

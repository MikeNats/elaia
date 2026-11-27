import { createHash } from 'node:crypto';

// A short name for one version of a plan: it changes when any letter of the plan changes.
export const fingerprint = (text: string): string =>
  createHash('sha256').update(text).digest('hex').slice(0, 12);

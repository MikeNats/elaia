import { createHash } from 'node:crypto';
import type { Ask } from '@/server/store/saved/asks';
import type { AppState } from '@/server/store/inMemory';
import type { ChatButtons } from '@/shared';

// Stands for this ask on this value: a press on an old card changes nothing.
export const askHash = (ask: Ask, from: string) =>
  createHash('sha256')
    .update(`${ask.kind}\n${ask.key}\n${from}\n${ask.value}`)
    .digest('hex')
    .slice(0, 16);

// A rule: what it says, and Add rule or Don't add.
const ruleCard = (ask: Ask): ChatButtons => ({
  says: ['The chat asks to add a rule every agent in this project follows:', ask.value],
  buttons: [
    { kind: 'answer-ask', label: 'Add rule', value: `yes:${askHash(ask, '')}` },
    { kind: 'answer-ask', label: "Don't add", value: 'no' },
  ],
  links: [],
});

// One card: what changes, from what to what, and Change or Keep it.
export function askCard(app: AppState, ask: Ask): ChatButtons | null {
  if (ask.kind === 'rule') return ruleCard(ask);
  const setting = app.deps.store.settings.get(ask.project).find((s) => s.key === ask.key);
  if (!setting) return null;
  const warn =
    setting.kind === 'command' ? ['⚠️ This command runs on your Mac for every ticket.'] : [];
  return {
    says: [
      'The chat asks to change a setting:',
      setting.label,
      `${setting.value} → ${ask.value}`,
      ...warn,
    ],
    buttons: [
      { kind: 'answer-ask', label: 'Change', value: `yes:${askHash(ask, setting.value)}` },
      { kind: 'answer-ask', label: 'Keep it', value: 'no' },
    ],
    links: [],
  };
}

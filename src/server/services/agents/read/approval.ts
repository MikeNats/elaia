import { plainRule, safeToAllow, splitRules, type Denial } from '@/server/services/agents';
import type { ChatLine } from '@/shared';

const SAY_NO = 'No, I did not allow that. Find another way, or tell me what you need it for.';

// A numbered item; its later lines (a code box) are indented so they stay inside the item.
const listItem = (n: number, text: string) => {
  const marker = `${n}. `;
  return marker + text.split('\n').join(`\n${' '.repeat(marker.length)}`);
};

// Everything one answer was refused, as one card and one decision. A refusal whose rules Claude
// would read as more than shown (a bare `Bash` after a `)`) is not allowed from the card.
export function approvalFor(denied: Denial[], at: string): ChatLine[] {
  if (denied.length === 0) return [];
  const allowable = denied.filter((d) => safeToAllow(d.allow));
  const rules = [...new Set(allowable.flatMap((d) => splitRules(d.allow)))];
  const cannot = denied.flatMap((d, i) => (allowable.includes(d) ? [] : [`number ${i + 1}`]));
  const which = denied.length === 1 ? 'this' : cannot.join(', ');
  const things = denied.length === 1 ? '1 thing' : `${denied.length} things`;
  const text = [
    `**Claude needs your OK for ${things}:**`,
    '',
    ...denied.map((d, i) => listItem(i + 1, d.wants)),
    '',
    ...(rules.length > 0 ? [`Allows in this chat: ${rules.map(plainRule).join(' · ')}`] : []),
    ...(cannot.length > 0
      ? [
          `Elaia can't allow ${which} from here: Claude would read part of the command as a ` +
            'separate rule. Ask the agent for a simpler command.',
        ]
      : []),
  ].join('\n');
  const allow = { kind: 'allow' as const, label: 'Allow and retry', value: rules.join(',') };
  return [
    {
      at,
      kind: 'approval',
      text,
      shown: true,
      source: 'chat',
      actions: [
        ...(rules.length > 0 ? [allow] : []),
        { kind: 'reply', label: 'No', value: SAY_NO },
      ],
    },
  ];
}

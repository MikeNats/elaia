import { planHash, type Epic } from '@/server/store/epics';
import { NO_BUTTONS, type ChatButtons } from '@/shared';

const BRAINSTORM =
  'Brainstorm first. Ask and answer in the chat. The tickets are cut only when you press Cut the tickets.';

function cutText(epic: Epic, changed: boolean): string[] {
  const number = new Map(epic.tickets.map((t, i) => [t.key, i + 1]));
  const after = (deps: string[]) =>
    deps.length > 0 ? ` (after ${deps.map((k) => number.get(k)).join(', ')})` : '';
  return [
    `Epic: ${epic.title} — ${epic.tickets.length} tickets`,
    epic.goal,
    ...epic.tickets.map((t, i) => `${i + 1}. ${t.title}${after(t.dependsOn)}`),
    epic.ordered ? 'Runs in your order, one after another.' : 'Runs in parallel where it can.',
    ...(changed ? ['The plan changed after you approved it. Approve it again to go on.'] : []),
  ];
}

// What an epic's chat offers now. `epic` is trusted: only Elaia's store can say it is approved.
// An Approve button's value is "<epic>:<plan hash>": it approves only that plan.
export function epicButtons(slug: string, epic: Epic, changed: boolean): ChatButtons {
  if (epic.status !== 'proposed') return NO_BUTTONS;
  if (epic.tickets.length === 0)
    return {
      says: [BRAINSTORM],
      buttons: [{ kind: 'cut-epic', label: 'Cut the tickets', value: slug }],
      links: [],
    };
  const value = `${slug}:${planHash(epic)}`;
  return {
    says: cutText(epic, changed),
    buttons: [
      { kind: 'approve-epic', label: 'Approve whole epic', value },
      { kind: 'approve-tickets', label: 'Approve tickets', value },
    ],
    links: [
      { kind: 'open-file', label: 'Open the epic', value: `docs/elaia/epics/${slug}/epic.json` },
    ],
  };
}

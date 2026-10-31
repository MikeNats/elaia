import { planHash, type Epic } from '@/server/store/epics';
import { epicChat, MAIN_CHAT, type EpicView, type ChatLine } from '@/shared';
import { changedSinceApproved, trustedEpics } from './approved';
import { cardOpen, dropCards } from '../cards/line';
import { startPlanning } from './plan';
import { addLines } from '../chats/addLines';
import type { AppState } from '../../store/types';

// Every ticket closed (merged or cancelled): the epic leaves the tree. Its file and chats stay.
const allClosed = (epic: Epic) =>
  epic.tickets.length > 0 &&
  epic.tickets.every((t) => t.state === 'merged' || t.state === 'cancelled');

export function epicViews(app: AppState, project: string): EpicView[] {
  return trustedEpics(app, project).flatMap(({ slug, epic }) =>
    epic && !allClosed(epic)
      ? [{ slug, title: epic.title, status: epic.status, tickets: epic.tickets }]
      : [],
  );
}

function cutText(slug: string, epic: Epic, changed: boolean): string {
  const number = new Map(epic.tickets.map((t, i) => [t.key, i + 1]));
  const after = (deps: string[]) =>
    deps.length > 0 ? ` (after ${deps.map((k) => number.get(k)).join(', ')})` : '';
  return [
    `**Epic: ${epic.title}** — ${epic.tickets.length} tickets`,
    epic.goal,
    '',
    ...epic.tickets.map((t, i) => `${i + 1}. ${t.title}${after(t.dependsOn)}`),
    '',
    epic.ordered ? 'Runs in your order, one after another.' : 'Runs in parallel where it can.',
    `File: \`docs/elaia/epics/${slug}/epic.json\``,
    ...(changed ? ['', 'The plan changed after you approved it. Approve it again to go on.'] : []),
  ].join('\n');
}

// The cut to approve. Its buttons' value is "<epic>:<plan hash>": Approve takes only that plan.
export function cutCard(app: AppState, project: string, slug: string, epic: Epic): ChatLine {
  const plan = planHash(epic);
  return {
    at: app.deps.now(),
    kind: 'approval',
    text: cutText(slug, epic, changedSinceApproved(app, project, slug, epic)),
    shown: true,
    source: 'chat',
    actions: [
      { kind: 'approve-epic', label: 'Approve: whole epic', value: `${slug}:${plan}` },
      { kind: 'approve-tickets', label: 'Approve: ticket by ticket', value: `${slug}:${plan}` },
      { kind: 'reply', label: 'Change', value: `I want to change the epic "${epic.title}".` },
    ],
  };
}

// The first cut of an epic: say so in the main chat and open the epic's own chat.
function announce(app: AppState, project: string, slug: string, title: string): void {
  const text = `Epic "${title}" is ready. Continue in its own chat: approve or change it there.`;
  const open = { kind: 'open' as const, label: 'Open epic chat', value: epicChat(slug) };
  addLines(app, { project, thread: MAIN_CHAT }, [
    { at: app.deps.now(), kind: 'progress', text, shown: true, source: 'chat', actions: [open] },
  ]);
  app.deps.post({ type: 'focus', ref: { project, thread: epicChat(slug) } });
}

// After the planner writes an epic: show its cut once in the epic's chat, or say what is wrong.
export function offerCuts(app: AppState, project: string): void {
  const main = { project, thread: MAIN_CHAT };
  const mainSeen = new Set(app.deps.store.threads.read(main).map((e) => e.text));
  const at = app.deps.now();
  for (const { slug, epic, problem } of trustedEpics(app, project)) {
    if (problem) {
      const text = `The epic file docs/elaia/epics/${slug}/epic.json is not valid: ${problem}. Ask me to fix it.`;
      if (!mainSeen.has(text))
        addLines(app, main, [{ at, kind: 'error', text, shown: true, source: 'chat' }]);
      continue;
    }
    if (epic?.status !== 'proposed') continue;
    const ref = { project, thread: epicChat(slug) };
    const shown = app.deps.store.threads.read(ref);
    if (epic.tickets.length === 0) {
      if (shown.length === 0) startPlanning(app, project, slug, epic);
      continue;
    }
    const card = cutCard(app, project, slug, epic);
    if (shown.some((e) => e.text === card.text)) continue;
    // A changed epic: its older card no longer fits (its own chat holds no other epic's card).
    // Another card open: this one comes later.
    dropCards(app, ref, ['approve-epic']);
    if (cardOpen(app, ref)) continue;
    addLines(app, ref, [card]);
    if (shown.length === 0) announce(app, project, slug, epic.title);
  }
}

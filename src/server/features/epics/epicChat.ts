import type { Epic } from '@/server/store/guardrails/output/epicSchema';
import { planHash } from '@/server/store/guardrails/tools/planHash';
import { epicChat, MAIN_CHAT, type EpicView, NO_BUTTONS, type ChatButtons } from '@/shared';
import { chatReply } from '@/server/features/chats/chatTurn';
import { note, addLines } from '@/server/features/chats/chatLines';
import { chatBusy } from '@/server/features/chats/send';
import type { AppState } from '@/server/store/inMemory';
import { trustedEpics, trustedEpic } from './approval';

// The tool asks no questions and waits for no approval: epics are cut and start by themselves.
const onTheLoop = (app: AppState, project: string) => app.projects.get(project)?.onTheLoop === true;

// The epic chat's first job: work out the tickets. The main chat only wrote the goal and brief.
function planningPrompt(slug: string, epic: Epic, byItself = false): string {
  const sources =
    epic.sources.length > 0 ? `Sources: ${epic.sources.join(', ')}` : 'No source files.';
  return [
    `Work out the tickets for this epic, "${epic.title}".`,
    `Goal: ${epic.goal}`,
    `Brief: ${epic.brief || epic.goal}`,
    sources,
    '',
    'Do the research it needs first. For reviews, run several at once with subagents (one per area,',
    'for example security, performance, bugs, tests), read their findings, and keep only real ones.',
    `Then write the tickets into docs/elaia/epics/${slug}/epic.json, as "tickets": [{"key", "title",`,
    '"brief": what to build and how we know it works, "dependsOn": [other keys]}]. A key is short',
    'kebab-case, like "csv-export": letters, digits and "-" only. Each ticket must be',
    'buildable and reviewable on its own. Change only "tickets" (and "goal" if it was unclear).',
    'Never touch status, approval, ticketId or state. Then stop with a short summary of the cut:',
    byItself
      ? 'its tickets start by themselves. Ask me nothing: where a choice is open, pick the simplest.'
      : 'Elaia shows me the cut to approve.',
  ].join('\n');
}

// The epic chat's first turn: talk it through with you. No tickets until you say so.
function brainstormPrompt(epic: Epic): string {
  const sources =
    epic.sources.length > 0 ? `Sources: ${epic.sources.join(', ')}` : 'No source files.';
  return [
    `Brainstorm this epic with me, "${epic.title}", before any tickets.`,
    `Goal: ${epic.goal}`,
    `Brief: ${epic.brief || epic.goal}`,
    sources,
    '',
    'Read what you need in the code. Then answer the questions in the brief, and ask me yours,',
    'one at a time. Do not write tickets into epic.json, do not start helpers to review a cut,',
    'and change no code. I press Cut the tickets when I am ready; only then are tickets cut.',
  ].join('\n');
}

export const createdWords = (title: string, byItself = false) =>
  byItself
    ? `Created the epic "${title}". Its own chat cuts it into tickets, and they start by themselves.`
    : `Created the epic "${title}". Its own chat brainstorms it with you first.`;

// A new epic with no tickets: say so in the main chat, open the epic chat, and start it.
export function startEpicChat(app: AppState, project: string, slug: string, epic: Epic): void {
  const key = `${project}::plan::${slug}`;
  if (app.starting.has(key)) return;
  app.starting.add(key);
  const ref = { project, thread: epicChat(slug) };
  const byItself = onTheLoop(app, project);
  const text = createdWords(epic.title, byItself);
  const open = { kind: 'open' as const, label: 'Open epic chat', value: ref.thread };
  addLines(app, { project, thread: MAIN_CHAT }, [
    { at: app.deps.now(), kind: 'progress', text, shown: true, source: 'chat', actions: [open] },
  ]);
  app.deps.post({ type: 'focus', ref });
  // Elaia's turn, not yours: no line in your name.
  const prompt = byItself ? planningPrompt(slug, epic, true) : brainstormPrompt(epic);
  void chatReply(app, ref, '', prompt).finally(() => app.starting.delete(key));
}

// Cut the tickets, pressed: the brainstorm ends, and the chat cuts. Refused while the chat answers.
export async function cutTickets(app: AppState, project: string, slug: string): Promise<void> {
  const ref = { project, thread: epicChat(slug) };
  const epic = trustedEpics(app, project).find((e) => e.slug === slug)?.epic;
  if (!epic) return note(app, ref, 'error', `The epic file of "${slug}" cannot be read now.`);
  if (chatBusy(app, ref))
    return note(
      app,
      ref,
      'error',
      'The chat is still answering. Wait for it, then cut the tickets.',
    );
  await chatReply(app, ref, 'Cut the tickets', planningPrompt(slug, epic));
}

// What changes each turn in an epic's chat: its status and how far each ticket is.
export function epicLive(app: AppState, project: string, slug: string): string {
  const epic = trustedEpic(app, project, slug);
  if (!epic)
    return `Elaia: this chat belongs to the epic in docs/elaia/epics/${slug}/, which cannot be read right now.`;
  const open = app.projects.get(project)?.tickets ?? [];
  const lines = epic.tickets.map((t) => {
    const live = open.find((o) => o.id === t.ticketId);
    const where = live ? `${live.stage}, ${live.summary}` : t.state;
    return `- ${t.key} — ${t.title} — ${t.ticketId ?? 'not started'} — ${where}`;
  });
  return [
    `Elaia: you are the chat of the epic "${epic.title}" (docs/elaia/epics/${slug}/epic.json, status: ${epic.status}).`,
    `Goal: ${epic.goal}`,
    ...(lines.length > 0
      ? ['Its tickets — key — title — ticket id — where it is:', ...lines]
      : [
          `No tickets yet. Brainstorm the epic with me (brief: ${epic.brief || epic.goal}). Cut tickets`,
          'only after I press Cut the tickets.',
        ]),
  ].join('\n');
}

// What an epic's chat is told once and keeps: how to work. Empty when the epic cannot be read.
export function epicChatRules(app: AppState, project: string, slug: string): string {
  if (!trustedEpic(app, project, slug)) return '';
  return [
    'Answer my questions about this epic and its tickets, and help me coordinate them.',
    'The live lines that come with my messages give the state of each ticket.',
    'While the status is "proposed" you may edit epic.json (tickets, briefs, dependsOn) when I ask.',
    'Never edit status, approval, ticketId or state. Elaia makes the tickets, and each ticket is',
    'planned in its own chat, with its own questions. Never write a spec or plan, never create a',
    "ticket, and never start a worktree or a coder: a ticket gets them from Elaia's Build button",
    'in its own chat.',
    'If I say "approve", tell me to press an Approve button in the right column.',
  ].join('\n');
}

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

// Tickets written with no brainstorm first: say so once in the main chat, and open the epic's chat.
const readyWords = (title: string) =>
  `Epic "${title}" is ready. Continue in its own chat: approve or change it there.`;
function announce(app: AppState, project: string, slug: string, title: string): void {
  const text = readyWords(title);
  const open = { kind: 'open' as const, label: 'Open epic chat', value: epicChat(slug) };
  addLines(app, { project, thread: MAIN_CHAT }, [
    { at: app.deps.now(), kind: 'progress', text, shown: true, source: 'chat', actions: [open] },
  ]);
  app.deps.post({ type: 'focus', ref: { project, thread: epicChat(slug) } });
}

// After the planner writes an epic: say what is wrong, start its brainstorm, or say it is ready.
// Each once: the main chat's lines say it was done, as the epic's own chat may have no line yet.
export function lookAtNewEpics(app: AppState, project: string): void {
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
    if (app.deps.store.threads.read(ref).length > 0) continue;
    if (epic.tickets.length === 0) {
      const said = createdWords(epic.title, onTheLoop(app, project));
      if (!mainSeen.has(said)) startEpicChat(app, project, slug, epic);
    } else if (!mainSeen.has(readyWords(epic.title))) announce(app, project, slug, epic.title);
  }
}

const BRAINSTORM =
  'Brainstorm first. Ask and answer in the chat. The tickets are cut only when you press Cut the tickets.';

function cutText(epic: Epic, changed: boolean): string[] {
  return [
    `Epic: ${epic.title} — ${epic.tickets.length} tickets`,
    epic.goal,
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

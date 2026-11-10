import { readEpic, updateEpic } from '@/server/store/inRepo/epics';
import type { Epic, EpicTicket } from '@/server/store/guardrails/output/epicSchema';
import type { SavedLink, SavedLinks } from '@/server/store/saved/projects';
import type { Uses } from '@/server/store/inMemory';

const NONE = { ticketId: null, state: 'waiting' } as const;

const fromFile = (epic: Epic): SavedLinks =>
  Object.fromEntries(
    epic.tickets.flatMap((t) =>
      t.ticketId ? [[t.key, { ticketId: t.ticketId, state: t.state }]] : [],
    ),
  );

// The store says which ticket each epic ticket became. An epic approved before the store kept
// links is read from its file once; after that, the file's ticketId and state count for nothing.
export function linksOf(app: Uses<'deps'>, project: string, slug: string, epic: Epic): SavedLinks {
  const saved = app.deps.store.links.get(project, slug);
  if (saved) return saved;
  if (!app.deps.store.approvals.get(project, slug)) return {};
  const seed = fromFile(epic);
  app.deps.store.links.set(project, slug, seed);
  return seed;
}

export const withTicket = (epic: Epic, key: string, change: Partial<EpicTicket>): Epic => ({
  ...epic,
  tickets: epic.tickets.map((t) => (t.key === key ? { ...t, ...change } : t)),
});

export const withLinks = (epic: Epic, links: SavedLinks): Epic => ({
  ...epic,
  tickets: epic.tickets.map((t) => ({ ...t, ...(links[t.key] ?? NONE) })),
});

// Elaia's own write: the store first, then the file, so people and the planner see it too.
export function saveLink(
  app: Uses<'deps'>,
  project: string,
  slug: string,
  key: string,
  link: SavedLink,
): void {
  const epic = readEpic(project, slug).epic;
  const links = epic ? linksOf(app, project, slug, epic) : app.deps.store.links.get(project, slug);
  app.deps.store.links.set(project, slug, { ...links, [key]: link });
  updateEpic(project, slug, (e) => withTicket(e, key, link));
}

// A chat that rewrote the ticket list wiped the file's links: write them back, so it reads them.
export function showLinks(app: Uses<'deps'>, project: string, slug: string): void {
  const epic = readEpic(project, slug).epic;
  if (!epic) return;
  const links = linksOf(app, project, slug, epic);
  const same = (t: EpicTicket) =>
    t.ticketId === (links[t.key] ?? NONE).ticketId && t.state === (links[t.key] ?? NONE).state;
  if (!epic.tickets.every(same)) updateEpic(project, slug, (e) => withLinks(e, links));
}

// Open tickets whose key left the plan. A new key for the same work would make a second ticket.
export const lostTickets = (epic: Epic, links: SavedLinks): string[] =>
  Object.entries(links)
    .filter(([key, l]) => l.state === 'started' && !epic.tickets.some((t) => t.key === key))
    .map(([, l]) => l.ticketId);

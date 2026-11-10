import { readEpic, readEpics, type EpicRead } from '@/server/store/inRepo/epics';
import { allMerged } from '@/server/store/inRepo/epicTickets';
import type { Epic } from '@/server/store/guardrails/output/epicSchema';
import { planHash } from '@/server/store/guardrails/tools/planHash';
import type { Uses } from '@/server/store/inMemory';
import { linksOf, withLinks } from './links';

// The file says what to build; only Elaia's store says you approved it and which tickets it made.
// A status, approval, ticketId or state written into epic.json by hand, agent or commit counts for nothing.
export function trusted(app: Uses<'deps'>, project: string, slug: string, file: Epic): Epic {
  const epic = withLinks(file, linksOf(app, project, slug, file));
  const saved = app.deps.store.approvals.get(project, slug);
  if (!saved || saved.plan !== planHash(epic))
    return { ...epic, status: 'proposed', approval: null };
  return { ...epic, status: allMerged(epic) ? 'done' : 'approved', approval: saved.approval };
}

// You approved this epic once, and its plan changed since.
export function changedSinceApproved(
  app: Uses<'deps'>,
  project: string,
  slug: string,
  epic: Epic,
): boolean {
  const saved = app.deps.store.approvals.get(project, slug);
  return saved !== null && saved.plan !== planHash(epic);
}

const trustedRead = (app: Uses<'deps'>, project: string, read: EpicRead): EpicRead =>
  read.epic ? { ...read, epic: trusted(app, project, read.slug, read.epic) } : read;

export const trustedEpics = (app: Uses<'deps'>, project: string): EpicRead[] =>
  readEpics(project).map((read) => trustedRead(app, project, read));

export const trustedEpic = (app: Uses<'deps'>, project: string, slug: string): Epic | null =>
  trustedRead(app, project, readEpic(project, slug)).epic;

import { MAIN_CHAT, type ChatLine, type ChatRef } from '@/shared';
import { cardOpen, cardsInLine, closeCards, dropCards } from '../../cards/line';
import { chatLineNow, note, addLines, youLine } from '../../chats/addLines';
import { refresh } from '../../projects/refresh';
import { keepTrust, repoRunnables, trustedNow, trustHash } from './whatCanRun';
import { runHeld } from '../../chats/send/afterTrust';
import { offerSetup } from '../steps';
import { projectRef } from '../buttons';
import { trustCardText } from './text';
import type { ReplyOptions } from '../../chats/reply/replyOnce';
import { oneAtATime } from '../../../utils/oneAtATime';
import { settingUp } from '../askTool';
import { waitsForTool } from '../projectTool';
import type { AppState } from '../../../store/types';

export const NOT_TRUSTED_TURN =
  'Elaia did not start the agent: this repo is not trusted yet. Press Trust in the main chat.';
export const NOT_TRUSTED_SETUP =
  'Elaia did not run Set up: this repo is not trusted yet. Press Trust in the main chat.';
export const TRUSTED = 'Trusted. Elaia asks again when this list changes.';
export const NOT_NOW = 'Nothing from this repo runs until you press Trust.';
export const TRUST_CHANGED =
  'What this repo can run changed since that card. Read the new card, then press Trust there.';

// The card while the repo can run things you have not trusted: in the chat that needs it
// (`where`, the main chat by default). After Not now only your own action (force) shows it again.
export function offerTrust(
  app: AppState,
  project: string,
  force = false,
  where: ChatRef = projectRef(project),
): Promise<void> {
  return oneAtATime(app, `trust:${project}`, () => offerTrustNow(app, project, force, where));
}

// Every Trust card of the project goes: the main chat's, and the ones shown where you were.
function dropTrustCards(app: AppState, project: string): void {
  const chats = app.trustChats.get(project) ?? new Set();
  for (const thread of [MAIN_CHAT, ...chats]) dropCards(app, { project, thread }, ['trust']);
  app.trustChats.delete(project);
}

async function offerTrustNow(app: AppState, project: string, force: boolean, ref: ChatRef) {
  if (await trustedNow(app, project)) return dropTrustCards(app, project);
  // Setup writes the repo's settings and keeps them trusted when its turn ends: no card meanwhile.
  if (!force && settingUp(app, project)) return;
  // The workflow tool comes first: its card is the one on screen.
  if (waitsForTool(app, project)) return;
  if (app.trustDeclined.has(project) && !force) return;
  const items = await repoRunnables(app, project);
  const hash = trustHash(items);
  // By hash, not text: the card can read the same while what Trust checks has changed.
  const same = (e: ChatLine) => e.actions?.some((a) => a.kind === 'trust' && a.value === hash);
  if (cardsInLine(app, ref).some(same)) return;
  dropCards(app, ref, ['trust']);
  if (cardOpen(app, ref)) return;
  app.trustDeclined.delete(project);
  if (ref.thread !== MAIN_CHAT) {
    const chats = app.trustChats.get(project) ?? new Set<string>();
    app.trustChats.set(project, chats.add(ref.thread));
  }
  addLines(app, ref, [
    {
      ...chatLineNow(app, 'approval', ''),
      ...trustCardText(project, items),
      actions: [
        { kind: 'trust', label: 'Trust', value: hash },
        { kind: 'not-trust', label: 'Not now', value: project },
      ],
    },
  ]);
}

// Trust, pressed in `thread`: what the card listed is saved as yours. A card older than the
// files trusts nothing.
export async function trustRepo(app: AppState, project: string, hash: string, thread?: string) {
  const ref = { project, thread: thread ?? MAIN_CHAT };
  addLines(app, ref, [chatLineNow(app, 'you', 'Trust')]);
  if (hash !== trustHash(await repoRunnables(app, project))) {
    note(app, ref, 'progress', TRUST_CHANGED);
    return offerTrust(app, project, true, ref);
  }
  await keepTrust(app, project);
  closeCards(app, ref, ['trust']);
  dropTrustCards(app, project);
  app.trustDeclined.delete(project);
  note(app, ref, 'progress', TRUSTED);
  try {
    await offerSetup(app, project);
    // What waited for Trust goes on now: an epic's tickets, then the held Builds and messages.
    await refresh(app, project);
  } finally {
    await runHeld(app, project);
  }
}

export function notNowTrust(app: AppState, project: string, thread?: string): void {
  const ref = { project, thread: thread ?? MAIN_CHAT };
  closeCards(app, ref, ['trust']);
  addLines(app, ref, [chatLineNow(app, 'you', 'Not now')]);
  app.trustDeclined.add(project);
  note(app, ref, 'progress', NOT_NOW);
}

// A turn that waits for your Trust. Your line shows now; the turn runs once, after Trust.
export function holdForTrust(app: AppState, ref: ChatRef, text: string, opts: ReplyOptions) {
  if (text && !opts.queued) addLines(app, ref, [youLine(app, text, opts.photos)]);
  const held = app.heldForTrust.get(ref.project) ?? [];
  const { prompt, push, commitNow, build, photos, setupStep } = opts;
  const turn = { ref, text, prompt, push, commitNow, build, photos, setupStep };
  app.heldForTrust.set(ref.project, [...held, turn]);
}

export const trustActions = (app: AppState) => ({
  trust: (p: string, hash: string, thread?: string) => trustRepo(app, p, hash, thread),
  notNowTrust: (p: string, thread?: string) => notNowTrust(app, p, thread),
});

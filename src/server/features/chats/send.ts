import path from 'node:path';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import {
  type Image,
  type ChatRef,
  type Photo,
  chatKey,
  epicSlugOf,
  MAIN_CHAT,
  isProjectChat,
  todoOf,
} from '@/shared';
import { planOnFirstLine } from '@/server/features/tickets/planTicket';
import type { AppState, QueuedReply } from '@/server/store/inMemory';
import { closeTicket, push } from '@/server/features/tickets/ticketButtons';
import { inboxDir } from '@/server/store/epics';
import { ignoreElaiaDocs } from '@/server/services/memory/elaiaFolder';
import { runReply, type ReplyOptions } from './chatTurn';
import { note, addLines, youLine, chatLineNow } from './chatLines';
import { postScreenState } from './screen';
import { asksForEpic, coderWorking, folderFor } from './howClaudeStarts';
import { chatRulesFor, noCommitFor } from './chatLimits';
import { NOT_PICKED, needsLogin, whichAgent } from './whichAgent';

// Photos always go to the agent: they never run a step.
function sendPhotos(app: AppState, ref: ChatRef, text: string, images: Image[]) {
  const photos = app.deps.store.uploads.save(ref, images);
  const words = text.trim() ? text : photos.length === 1 ? 'See the photo.' : 'See the photos.';
  return toAgent(app, ref, words, photos);
}

// A line you typed in a chat, maybe with photos.
export async function send(
  app: AppState,
  ref: ChatRef,
  text: string,
  images: Image[] = [],
): Promise<void> {
  // VS Code is closing: the message is not taken (it would only wait for ever).
  if (app.disposed) return;
  // Nobody can answer yet: your words stay in the chat, with what to do first.
  const who = needsLogin(app).length > 0 ? 'login' : whichAgent(app);
  if (who === 'login' || who === 'ask' || who === 'none') {
    addLines(app, ref, [youLine(app, text), chatLineNow(app, 'progress', NOT_PICKED[who])]);
    return;
  }
  if (images.length > 0) return sendPhotos(app, ref, text, images);
  if (planOnFirstLine(app, ref, text)) return;
  await toAgent(app, ref, text);
}

// Your line goes to the agent, now or after the running turn, with its photos.
export async function toAgent(app: AppState, ref: ChatRef, text: string, photos: Photo[] = []) {
  if (!(await notNow(app, ref, text, photos)))
    await runReply(app, ref, text, { prompt: null, photos });
}

// The chat answers: a turn runs, starts, or others wait their turn.
export function chatBusy(app: AppState, ref: ChatRef): boolean {
  const key = chatKey(ref);
  return app.turns.isBusy(ref) || app.startingTurns.has(key) || app.queued.has(key);
}

// Marks a ticket's pressed step (Build, Create the PR) from the press until its turn runs or
// waits in line.
export const stepKey = (project: string, id: string) => `${project}::run::${id}`;

// Something runs for this chat now: a turn, one waiting its turn, a pressed step on its way, or
// its Close or Cancel. The refresh after a turn is not in it.
export function running(app: AppState, ref: ChatRef): boolean {
  const key = chatKey(ref);
  return (
    app.turns.isBusy(ref) ||
    app.queued.has(key) ||
    app.starting.has(stepKey(ref.project, ref.thread)) ||
    app.runningTurns.has(key) ||
    app.ending.has(key)
  );
}

// The ticket's Close or Cancel runs now, or null: no agent starts in it.
export function endingWhy(app: AppState, ref: ChatRef): string | null {
  const how = app.ending.get(chatKey(ref));
  if (!how) return null;
  return `This ticket is being ${how === 'close' ? 'closed' : 'cancelled'}. Wait for it to finish.`;
}

// You wrote, or Elaia started a turn, while the chat was busy. Its line shows at once and
// waits; it goes to the agent, in order, as soon as the running turn ends.
export function queueIfBusy(app: AppState, ref: ChatRef, turn: Omit<QueuedReply, 'ref'>): boolean {
  const key = chatKey(ref);
  // Busy: then this one waits too, in order.
  if (!chatBusy(app, ref)) {
    // This one goes now: the chat counts as busy from this moment, not once its agent runs.
    app.startingTurns.add(key);
    return false;
  }
  app.queued.set(key, [...(app.queued.get(key) ?? []), { ...turn, ref }]);
  // A turn Elaia starts itself has no line of yours. An empty one would also clear the dot.
  if (turn.text) addLines(app, ref, [youLine(app, turn.text, turn.photos)]);
  postScreenState(app);
  return true;
}

// A turn that waited for a busy chat: its line is shown already; it keeps its photos.
export const waited = (turn: QueuedReply): ReplyOptions => ({
  prompt: turn.prompt,
  commitNow: turn.commitNow,
  takesWords: turn.takesWords,
  push: turn.push,
  queued: true,
  photos: turn.photos,
});

// The next waiting turn, taken off the queue.
export function takeQueued(app: AppState, ref: ChatRef): QueuedReply | null {
  const key = chatKey(ref);
  const [next, ...rest] = app.queued.get(key) ?? [];
  if (rest.length > 0) app.queued.set(key, rest);
  else app.queued.delete(key);
  // The count on screen goes down at once, even when this turn cannot run.
  if (next) postScreenState(app);
  return next ?? null;
}

const NOT_SENT = 'Not sent: Elaia closed before it ran. Send it again.';

// VS Code is closing: every waiting turn is dropped, and its chat says so once.
export function dropQueued(app: AppState): void {
  for (const [first] of app.queued.values()) if (first) note(app, first.ref, 'error', NOT_SENT);
  app.queued.clear();
}

export function queuedView(app: AppState): Record<string, number> {
  return Object.fromEntries([...app.queued].map(([key, list]) => [key, list.length]));
}

type Ask = Pick<ReplyOptions, 'prompt' | 'commitNow' | 'takesWords'>;

// Your own words, or a turn that takes them (Build): no button's rights or other command, no skill
// command (it works only as the first words of a turn), and no epic ask (it gets other tools).
export function plainTurn(ref: ChatRef, text: string, ask: Ask): boolean {
  if (ask.commitNow) return false;
  if (ask.takesWords) return true;
  if (ask.prompt !== null && ask.prompt !== text) return false;
  return !text.startsWith('/') && !asksForEpic(ref, text);
}

// What a chat turn's claude is started with that can change while it runs (No commit, a coder,
// the model, the folder): the same, or your words wait.
export function turnRules(app: AppState, ref: ChatRef): string {
  const s = app.deps.settings();
  const { store } = app.deps;
  return JSON.stringify([
    [s.claudePath, s.allowedTools],
    [chatRulesFor(app), noCommitFor(app, ref, {}), coderWorking(app, ref)],
    [store.models.get(ref), store.efforts.get(ref), folderFor(app, ref)],
  ]);
}

// You typed while a plain turn runs on the chat's open claude: your words go in now, and that
// turn answers them too. False: they wait their turn, as before.
export function steered(app: AppState, ref: ChatRef, text: string, photos: Photo[]): boolean {
  // Others wait already: yours waits behind them, so the order holds.
  if (app.queued.has(chatKey(ref)) || !plainTurn(ref, text, { prompt: null })) return false;
  if (!app.turns.steer(ref, { text, photos, rules: turnRules(app, ref) })) return false;
  addLines(app, ref, [youLine(app, text, photos)]);
  return true;
}

// Your Stop. A running agent stops; a turn still starting is marked, so its agent never starts.
// Turns waiting behind it still run.
export function stopChat(app: AppState, ref: ChatRef): void {
  if (app.turns.stop(ref)) return;
  const key = chatKey(ref);
  if (!app.startingTurns.has(key)) return;
  // A turn still starting says Stopped. itself when it ends: one line either way.
  app.stopPressed.add(key);
  postScreenState(app);
}

// Asked at each step before the agent starts: Stop was pressed, so the turn ends here.
export function stoppedNow(app: AppState, ref: ChatRef): boolean {
  if (!app.stopPressed.delete(chatKey(ref))) return false;
  addLines(app, ref, [chatLineNow(app, 'progress', 'Stopped.')]);
  return true;
}

const TYPED = /^\s*(push|close)\s*[.!]?\s*$/i;

// "push" or "close", typed alone in a ticket's chat, runs that step for this ticket.
function typedStep(app: AppState, ref: ChatRef, text: string): Promise<void> | null {
  const word = TYPED.exec(text)?.[1]?.toLowerCase();
  if (word === 'close') return closeTicket(app, ref, text);
  if (word === 'push') return push(app, ref, text);
  return null;
}

// No turn of its own now: a step typed alone in a ticket's chat, or a busy chat (its running
// turn takes it, or it waits, with its photos). Photos are never a step.
export async function notNow(
  app: AppState,
  ref: ChatRef,
  text: string,
  photos: Photo[] = [],
): Promise<boolean> {
  const ticketChat = !isProjectChat(ref.thread) && !epicSlugOf(ref.thread) && !todoOf(ref.thread);
  const step = ticketChat && photos.length === 0 ? typedStep(app, ref, text) : null;
  if (step) return step.then(() => true);
  // A plain turn of yours runs on the chat's open claude: your words go in now.
  if (steered(app, ref, text, photos)) return true;
  return queueIfBusy(app, ref, { text, prompt: null, photos });
}

const MAX_BYTES = 15 * 1024 * 1024;

// A name that is safe on disk and does not overwrite a file already there.
function freeName(dir: string, name: string): string {
  const safe = path.basename(name).replace(/[^\w.\- ]/g, '_') || 'file';
  const { name: stem, ext } = path.parse(safe);
  let candidate = safe;
  for (let n = 2; existsSync(path.join(dir, candidate)); n++) candidate = `${stem}-${n}${ext}`;
  return candidate;
}

// Files dropped on the main chat land in docs/elaia/inbox/; the planner moves them into an epic.
export function saveInbox(
  app: AppState,
  project: string,
  files: { name: string; data: string }[],
): void {
  const ref = { project, thread: MAIN_CHAT };
  // A deleted or moved repo: never make its folder again.
  if (!existsSync(project))
    return note(app, ref, 'error', `The project folder is missing: ${project}`);
  ignoreElaiaDocs(project, true);
  const dir = inboxDir(project);
  mkdirSync(dir, { recursive: true });
  const saved: string[] = [];
  const skipped: string[] = [];
  for (const file of files) {
    const bytes = Buffer.from(file.data, 'base64');
    if (bytes.length > MAX_BYTES) {
      skipped.push(file.name);
      continue;
    }
    const name = freeName(dir, file.name);
    writeFileSync(path.join(dir, name), bytes);
    saved.push(`\`docs/elaia/inbox/${name}\``);
  }
  if (saved.length > 0) {
    note(app, ref, 'progress', `Added ${saved.join(', ')}. Ask me to plan an epic from them.`);
  }
  if (skipped.length > 0)
    note(app, ref, 'error', `Too big to add (over 15 MB): ${skipped.join(', ')}`);
}

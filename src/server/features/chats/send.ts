import path from 'node:path';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import {
  type ChatRef,
  type Photo,
  chatKey,
  epicSlugOf,
  MAIN_CHAT,
  isProjectChat,
  todoOf,
} from '@/shared';
import type { Image } from '@/shared/guardrails/input/photoLimits';
import type { AppState, Uses } from '@/server/store/inMemory';
import { inboxDir } from '@/server/store/inRepo/epics';
import { ignoreElaiaDocs } from '@/server/store/inRepo/elaiaFolder';
import { runReply } from './chatTurn';
import { note, addLines, youLine, chatLineNow } from './output/chatLines';
import { MAX_BYTES, freeName } from '@/server/features/chats/guardrails/input/droppedFiles';
import { NOT_PICKED, needsLogin, whichAgent } from './start/whichAgent';
import { plainTurn, turnRules } from './start/turnRules';
import { queueIfBusy } from './running/queue';

// Photos always go to the agent: they never run a step.
function sendPhotos(app: AppState, ref: ChatRef, text: string, images: Image[]) {
  const photos = app.deps.store.uploads.save(ref, images);
  const words = text.trim() ? text : photos.length === 1 ? 'See the photo.' : 'See the photos.';
  return toAgent(app, ref, words, photos);
}

// Nobody can answer yet (not logged in, or no agent picked): your words stay in the chat, with
// what to do first.
function nobodyAnswers(app: AppState, ref: ChatRef, text: string): boolean {
  const who = needsLogin(app).length > 0 ? 'login' : whichAgent(app);
  if (who !== 'login' && who !== 'ask' && who !== 'none') return false;
  addLines(app, ref, [youLine(app, text), chatLineNow(app, 'progress', NOT_PICKED[who])]);
  return true;
}

// STORY: you send a line in a chat, maybe with photos.
export async function send(
  app: AppState,
  ref: ChatRef,
  text: string,
  images: Image[] = [],
): Promise<void> {
  // 1. VS Code is closing: the message is not taken (it would only wait for ever).
  if (app.disposed) return;
  // 2. Nobody can answer yet: your words stay, with what to do first.
  if (nobodyAnswers(app, ref, text)) return;
  // 3. Photos always go to the agent.
  if (images.length > 0) return sendPhotos(app, ref, text, images);
  // 4. The first words in a ticket's chat that was never planned plan it.
  if (app.hooks.planOnFirstLine(ref, text)) return;
  // 5. Anything else goes to the agent, now or after the running turn.
  await toAgent(app, ref, text);
}

// Your line goes to the agent, now or after the running turn, with its photos.
export async function toAgent(app: AppState, ref: ChatRef, text: string, photos: Photo[] = []) {
  if (!(await notNow(app, ref, text, photos)))
    await runReply(app, ref, text, { prompt: null, photos });
}

// You typed while a plain turn runs on the chat's open claude: your words go in now, and that
// turn answers them too. False: they wait their turn, as before.
export function steered(app: AppState, ref: ChatRef, text: string, photos: Photo[]): boolean {
  // Others wait already: yours waits behind them, so the order holds.
  if (app.queued.has(chatKey(ref)) || !plainTurn(text, { prompt: null })) return false;
  if (!app.turns.steer(ref, { text, photos, rules: turnRules(app, ref) })) return false;
  addLines(app, ref, [youLine(app, text, photos)]);
  return true;
}

const TYPED = /^\s*(push|close)\s*[.!]?\s*$/i;

// "push" or "close", typed alone in a ticket's chat, runs that step for this ticket.
function typedStep(app: Uses<'hooks'>, ref: ChatRef, text: string): Promise<void> | null {
  const word = TYPED.exec(text)?.[1]?.toLowerCase();
  return word === 'close' || word === 'push' ? app.hooks.typedStep(ref, word, text) : null;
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

// STORY: files dropped on the main chat land in docs/elaia/inbox/.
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
    note(app, ref, 'progress', `Added ${saved.join(', ')}.`);
  }
  if (skipped.length > 0)
    note(app, ref, 'error', `Too big to add (over 15 MB): ${skipped.join(', ')}`);
}

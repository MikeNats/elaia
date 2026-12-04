import { existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { chatKey, type ChatRef, type VoiceState } from '@/shared';
import type { AppState } from '@/server/store/inMemory';
import { download, findTool, record, transcribe, type Recording } from './tools';

const MODEL_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin';
export const NO_TOOLS =
  'Voice needs two free tools. Run this once, then press 🎤 again: brew install whisper-cpp ffmpeg';
const MAC_ONLY = 'Voice works on macOS only for now.';

// One recording per app at a time: a second 🎤 press elsewhere ends the first.
const live = new WeakMap<AppState, { key: string; ref: ChatRef; rec: Recording; file: string }>();

const folder = (app: AppState) => path.join(app.deps.store.root, 'voice');
const modelFile = (app: AppState) => path.join(folder(app), 'ggml-base.bin');

function say(
  app: AppState,
  ref: ChatRef,
  state: VoiceState,
  extra: { text?: string; says?: string } = {},
) {
  app.deps.post({ type: 'voice', ref, state, ...extra });
}

// What stops 🎤 from working here, said plainly; null when it can record.
function problemHere(app: AppState): { state: VoiceState; problem: string } | null {
  if (process.platform !== 'darwin' && !process.env.ELAIA_FFMPEG)
    return { state: 'idle', problem: MAC_ONLY };
  if (!findTool('ffmpeg') || !findTool('whisper-cli')) return { state: 'idle', problem: NO_TOOLS };
  if (!existsSync(modelFile(app)))
    return { state: 'needs-model', problem: 'The speech model (148 MB) is not on this Mac yet.' };
  return null;
}

// STORY: 🎤 pressed. Elaia records outside the panel: VS Code gives panels no microphone.
export function voiceStart(app: AppState, ref: ChatRef): void {
  const problem = problemHere(app);
  if (problem) return say(app, ref, problem.state, { says: problem.problem });
  live.get(app)?.rec.kill();
  mkdirSync(folder(app), { recursive: true });
  const file = path.join(folder(app), `${Date.now()}.wav`);
  live.set(app, { key: chatKey(ref), ref, rec: record(findTool('ffmpeg') ?? '', file), file });
  say(app, ref, 'listening');
}

// STORY: 🎤 pressed again. The words go into your message box; you press Enter.
export async function voiceStop(app: AppState, ref: ChatRef): Promise<void> {
  const now = live.get(app);
  if (!now || now.key !== chatKey(ref)) return say(app, ref, 'idle');
  live.delete(app);
  say(app, ref, 'working');
  try {
    await now.rec.stop();
    const text = await transcribe(findTool('whisper-cli') ?? '', modelFile(app), now.file);
    say(
      app,
      ref,
      'idle',
      text ? { text } : { says: 'No words were heard. Try again, closer to the microphone.' },
    );
  } catch (err) {
    say(app, ref, 'idle', { says: err instanceof Error ? err.message : String(err) });
  } finally {
    // Your voice is never kept.
    rmSync(now.file, { force: true });
  }
}

// STORY: you said yes to the model download. Only then does Elaia fetch it.
export async function voiceModel(app: AppState, ref: ChatRef): Promise<void> {
  say(app, ref, 'downloading');
  try {
    await download(process.env.ELAIA_VOICE_MODEL_URL ?? MODEL_URL, modelFile(app));
    say(app, ref, 'idle', { says: 'The speech model is ready. Press 🎤 to speak.' });
  } catch (err) {
    say(app, ref, 'needs-model', { says: err instanceof Error ? err.message : String(err) });
  }
}

// Elaia closes: a recording still on ends, and its file goes.
export function stopVoice(app: AppState): void {
  const now = live.get(app);
  if (!now) return;
  now.rec.kill();
  live.delete(app);
  rmSync(now.file, { force: true });
}

export const voiceActions = (app: AppState) => ({
  voiceStart: (ref: ChatRef) => voiceStart(app, ref),
  voiceStop: (ref: ChatRef) => voiceStop(app, ref),
  voiceModel: (ref: ChatRef) => voiceModel(app, ref),
});

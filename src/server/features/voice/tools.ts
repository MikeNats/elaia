import { spawn, execFile } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, renameSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';

// VS Code started from the Dock has a short PATH: Homebrew's folders are looked at too.
const PLACES = ['/opt/homebrew/bin', '/usr/local/bin'];

// A program by name: an ELAIA_<NAME> path first (tests), then PATH, then Homebrew's folders.
export function findTool(name: 'ffmpeg' | 'whisper-cli'): string | null {
  const own = process.env[`ELAIA_${name.replace('-', '_').toUpperCase()}`];
  if (own) return existsSync(own) ? own : null;
  const dirs = [...(process.env.PATH ?? '').split(path.delimiter), ...PLACES];
  return dirs.map((d) => path.join(d, name)).find((file) => existsSync(file)) ?? null;
}

export interface Recording {
  // Ends the recording; resolves once the sound file is whole.
  stop(): Promise<void>;
  kill(): void;
}

// The Mac's default microphone into a 16 kHz mono file, as Whisper wants it. At most 5 minutes.
export function record(ffmpeg: string, file: string): Recording {
  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'avfoundation', '-i', ':0'];
  const child = spawn(ffmpeg, [...args, '-t', '300', '-ar', '16000', '-ac', '1', file], {
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  const ended = new Promise<void>((resolve) => child.once('close', () => resolve()));
  child.on('error', () => undefined);
  return {
    // ffmpeg ends cleanly on q, and writes the file's last part.
    stop: () => {
      child.stdin.end('q');
      return ended;
    },
    kill: () => void child.kill('SIGKILL'),
  };
}

// Whisper's words for a sound file, in the language it hears. Its marks like [BLANK_AUDIO] go.
export function transcribe(whisper: string, model: string, file: string): Promise<string> {
  const args = ['-m', model, '-f', file, '-nt', '-np', '-l', 'auto'];
  return new Promise((resolve, reject) => {
    execFile(whisper, args, { timeout: 120_000 }, (err, stdout) => {
      if (err) return reject(new Error(`Whisper could not read the recording: ${err.message}`));
      resolve(
        stdout
          .replace(/\[[A-Z_ ]+\]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim(),
      );
    });
  });
}

// One download into a side file, renamed at the end: a cut download is never taken as a model.
export async function download(url: string, file: string): Promise<void> {
  mkdirSync(path.dirname(file), { recursive: true });
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`The download failed: ${res.status}`);
  const part = `${file}.part`;
  await pipeline(Readable.fromWeb(res.body as ReadableStream), createWriteStream(part));
  renameSync(part, file);
}

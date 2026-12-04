import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App } from '@/server/app';
import { NO_TOOLS } from '@/server/features/voice/voice';
import { createStore } from '@/server/store/saved';
import type { ToClient } from '@/shared';
import { FAKE_CLAUDE } from '../../../../support/fakeClaude';

let root: string;
let bin: string;
let posted: ToClient[];
let app: App;
const ref = { project: '/p', thread: 'project' };
const voice = () => posted.filter((m) => m.type === 'voice');

// A program that is only a node script: the fake ffmpeg and the fake Whisper.
function fake(name: string, body: string): string {
  const file = path.join(bin, name);
  writeFileSync(file, `#!/usr/bin/env node\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'elaia-voice-store-'));
  bin = mkdtempSync(path.join(tmpdir(), 'elaia-voice-bin-'));
  posted = [];
  // ffmpeg: writes the file it is given, and ends on the q it reads.
  const ffmpeg = fake(
    'ffmpeg',
    "const fs=require('fs');fs.writeFileSync(process.argv.at(-1),'RIFF');process.stdin.on('data',d=>{if(String(d).includes('q'))process.exit(0)});",
  );
  const whisper = fake('whisper-cli', "console.log('  Add a hover label [BLANK_AUDIO]\\n');");
  vi.stubEnv('ELAIA_FFMPEG', ffmpeg);
  vi.stubEnv('ELAIA_WHISPER_CLI', whisper);
  app = createApp({
    store: createStore(root),
    settings: () => ({ plugins: [], claudePath: FAKE_CLAUDE, allowedTools: [] }),
    post: (m) => posted.push(m),
    notify: () => undefined,
    now: () => new Date().toISOString(),
  });
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await app.dispose();
});

const withModel = () => {
  mkdirSync(path.join(root, 'voice'), { recursive: true });
  writeFileSync(path.join(root, 'voice', 'ggml-base.bin'), 'model');
};

describe('🎤 in a chat box', () => {
  it('press, talk, press again: the words come back for the box, and the recording goes', async () => {
    withModel();
    app.voiceStart(ref);
    expect(voice().at(-1)).toMatchObject({ state: 'listening', ref });
    await app.voiceStop(ref);
    expect(voice().map((m) => m.type === 'voice' && m.state)).toEqual([
      'listening',
      'working',
      'idle',
    ]);
    expect(voice().at(-1)).toMatchObject({ text: 'Add a hover label' });
    expect(readdirSync(path.join(root, 'voice'))).toEqual(['ggml-base.bin']);
  });

  it('no speech model yet: it asks before any download', () => {
    app.voiceStart(ref);
    expect(voice().at(-1)).toMatchObject({ state: 'needs-model' });
    expect(existsSync(path.join(root, 'voice', 'ggml-base.bin'))).toBe(false);
  });

  it('a tool is missing: it says the one install line, and records nothing', () => {
    withModel();
    vi.stubEnv('ELAIA_WHISPER_CLI', path.join(bin, 'nowhere'));
    app.voiceStart(ref);
    expect(voice().at(-1)).toMatchObject({ state: 'idle', says: NO_TOOLS });
    expect(NO_TOOLS).toContain('brew install whisper-cpp ffmpeg');
  });

  it('a stop with no recording for this chat changes nothing', async () => {
    await app.voiceStop(ref);
    expect(voice()).toEqual([{ type: 'voice', ref, state: 'idle' }]);
  });

  it('you say yes to the download: the model is fetched whole, then 🎤 is ready', async () => {
    const server = createServer((_, res) => res.end('the model'));
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    vi.stubEnv('ELAIA_VOICE_MODEL_URL', `http://127.0.0.1:${port}/ggml-base.bin`);
    await app.voiceModel(ref);
    server.close();
    expect(voice().map((m) => m.type === 'voice' && m.state)).toEqual(['downloading', 'idle']);
    expect(readdirSync(path.join(root, 'voice'))).toEqual(['ggml-base.bin']);
  });
});

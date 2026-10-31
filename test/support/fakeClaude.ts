import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FAKE_CLAUDE = fileURLToPath(new URL('../fixtures/fake-claude.mjs', import.meta.url));
chmodSync(FAKE_CLAUDE, 0o755);

// The id the fake gives a copied session (--fork-session).
export const FORK_SESSION = '0f0f0f0f-0000-4000-8000-00000000f0f0';

export interface FakeCall {
  args: string[];
  cwd: string;
  stdin: string;
  // The CLAUDE* and ELAIA_* variables it was started with.
  env: Record<string, string>;
}

// Points the fake at a recorded turn and returns how it was called.
export function fakeClaude(fixture: 'turn' | 'deny' | 'resume-fail' | 'limits' | 'showme') {
  const dir = mkdtempSync(path.join(tmpdir(), 'elaia-fake-claude-'));
  const log = path.join(dir, 'calls.jsonl');
  process.env.FAKE_CLAUDE_LOG = log;
  process.env.FAKE_CLAUDE_FIXTURE = fileURLToPath(
    new URL(`../fixtures/claude/${fixture}.jsonl`, import.meta.url),
  );
  delete process.env.FAKE_CLAUDE_FAIL;
  delete process.env.FAKE_CLAUDE_HANG;
  delete process.env.FAKE_CLAUDE_RESUME_FIXTURE;
  delete process.env.FAKE_CLAUDE_GONE;
  delete process.env.FAKE_CLAUDE_HOLD;
  delete process.env.FAKE_CLAUDE_DELAY_MS;
  delete process.env.FAKE_CLAUDE_HOLD_BUILDS;
  delete process.env.FAKE_CLAUDE_BUILD_FIXTURE;
  return {
    calls(): FakeCall[] {
      if (!existsSync(log)) return [];
      // The file can exist a moment before the fake writes its line.
      return readFileSync(log, 'utf8')
        .split('\n')
        .filter((l) => l.trim() !== '')
        .map((l) => JSON.parse(l) as FakeCall);
    },
    fail() {
      process.env.FAKE_CLAUDE_FAIL = '1';
    },
    // Reads the prompt, then never answers until it is stopped.
    hang() {
      process.env.FAKE_CLAUDE_HANG = '1';
    },
    // Every --resume fails the way a cleaned-away session does. `id`: only that session's.
    resumeFails(id?: string) {
      process.env.FAKE_CLAUDE_RESUME_FIXTURE = fileURLToPath(
        new URL('../fixtures/claude/resume-fail.jsonl', import.meta.url),
      );
      if (id) process.env.FAKE_CLAUDE_GONE = id;
    },
    // Every turn waits until the returned release() is called, so a test can act while one runs.
    hold(): () => void {
      const file = path.join(dir, 'release');
      process.env.FAKE_CLAUDE_HOLD = file;
      return () => writeFileSync(file, '');
    },
    // Only Build turns wait until release(); Inspect's own turns answer at once.
    holdBuilds(): () => void {
      const file = path.join(dir, 'release');
      process.env.FAKE_CLAUDE_HOLD = file;
      process.env.FAKE_CLAUDE_HOLD_BUILDS = '1';
      return () => writeFileSync(file, '');
    },
    // Build turns replay a coder the chat has started (fixtures/claude/build.jsonl). Held, the
    // coder's first step comes at once and the rest once released.
    buildWithCoder() {
      process.env.FAKE_CLAUDE_BUILD_FIXTURE = fileURLToPath(
        new URL('../fixtures/claude/build.jsonl', import.meta.url),
      );
    },
    // Each call waits this long before it answers, so the chat stays busy meanwhile.
    slow(ms: number) {
      process.env.FAKE_CLAUDE_DELAY_MS = String(ms);
    },
  };
}

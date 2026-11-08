import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FAKE_CLAUDE = fileURLToPath(new URL('../fixtures/fake-claude.mjs', import.meta.url));
chmodSync(FAKE_CLAUDE, 0o755);

export interface FakeCall {
  args: string[];
  cwd: string;
  stdin: string;
  // Open mode only: the words of the message, the raw line, the process number, a mid-turn line.
  text?: string;
  raw?: string;
  spawn?: number;
  steer?: boolean;
  // FAKE_CLAUDE_TRY_WRITE only: each file it tried to write, and "ok" or the error code.
  wrote?: Record<string, string>;
  // The CLAUDE* and ELAIA_* variables it was started with.
  env: Record<string, string>;
}

// Points the fake at a recorded turn and returns how it was called.
export function fakeClaude(fixture: 'turn' | 'deny' | 'resume-fail' | 'limits') {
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
  delete process.env.FAKE_CLAUDE_DEAF_INTERRUPT;
  delete process.env.FAKE_CLAUDE_EXIT_MS;
  delete process.env.FAKE_CLAUDE_RESUME_STAYS;
  delete process.env.FAKE_CLAUDE_ABSORB_STEER;
  delete process.env.FAKE_CLAUDE_HOLD_EACH;
  return {
    calls(): FakeCall[] {
      if (!existsSync(log)) return [];
      // The file can exist a moment before the fake writes its line.
      return readFileSync(log, 'utf8')
        .split('\n')
        .filter((l) => l.trim() !== '')
        .map((l) => JSON.parse(l) as FakeCall);
    },
    // How many different processes made the calls (open mode: one per chat).
    spawns(): number[] {
      const all = this.calls().flatMap((c) => (c.spawn === undefined ? [] : [c.spawn]));
      return [...new Set(all)];
    },
    fail() {
      process.env.FAKE_CLAUDE_FAIL = '1';
    },
    // Reads the prompt, then never answers until it is stopped.
    hang() {
      process.env.FAKE_CLAUDE_HANG = '1';
    },
    // Every --resume fails the way a cleaned-away session does. `id`: only that session's.
    // `stays`: an open claude stays running after it (one that exits is the usual case).
    resumeFails(id?: string, stays = false) {
      process.env.FAKE_CLAUDE_RESUME_FIXTURE = fileURLToPath(
        new URL('../fixtures/claude/resume-fail.jsonl', import.meta.url),
      );
      if (id) process.env.FAKE_CLAUDE_GONE = id;
      if (stays) process.env.FAKE_CLAUDE_RESUME_STAYS = '1';
    },
    // Every turn waits until the returned release() is called, so a test can act while one runs.
    // `each`: every held turn needs a release of its own.
    hold(each = false): () => void {
      const file = path.join(dir, 'release');
      process.env.FAKE_CLAUDE_HOLD = file;
      if (each) process.env.FAKE_CLAUDE_HOLD_EACH = '1';
      return () => writeFileSync(file, '');
    },
    // A line sent while it answers goes into that turn, as claude does while a tool runs.
    // Without this, it becomes its own turn once the answer ends, as when no tool runs.
    absorbSteers() {
      process.env.FAKE_CLAUDE_ABSORB_STEER = '1';
    },
    // Each call waits this long before it answers, so the chat stays busy meanwhile.
    slow(ms: number) {
      process.env.FAKE_CLAUDE_DELAY_MS = String(ms);
    },
  };
}

#!/usr/bin/env node
// A stand-in for `claude -p`: logs how it was called, then replays a recorded stream-json file.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { clearInterval, setInterval, setTimeout } from 'node:timers';

// The id a copied session (--fork-session) gets, as Claude gives a new one.
const FORK_SESSION = '0f0f0f0f-0000-4000-8000-00000000f0f0';
// A held turn prints the fixture's lines before this one at once, the rest once released.
const HOLD_MARK = '{"type":"fake_hold_here"}\n';

// The recorded answer for this call. A Build turn (it names a pause file) may have its own.
function fixtureText() {
  // FAKE_CLAUDE_GONE: only that session is gone; without it, every resumed one is.
  const at = process.argv.indexOf('--resume');
  const gone = process.env.FAKE_CLAUDE_GONE;
  const resuming =
    at >= 0 && process.env.FAKE_CLAUDE_RESUME_FIXTURE && (!gone || process.argv[at + 1] === gone);
  const build = process.env.ELAIA_PAUSE_FILE && process.env.FAKE_CLAUDE_BUILD_FIXTURE;
  const file = resuming ? process.env.FAKE_CLAUDE_RESUME_FIXTURE : build || process.env.FAKE_CLAUDE_FIXTURE;
  const text = readFileSync(file, 'utf8');
  return process.argv.includes('--fork-session')
    ? text.replace(/"session_id":"[^"]*"/g, `"session_id":"${FORK_SESSION}"`)
    : text;
}

function reply() {
  if (process.env.FAKE_CLAUDE_FAIL) {
    process.stderr.write('fake claude: something broke\n');
    process.exitCode = 1;
    return;
  }
  // A slow agent: the chat stays busy, so a test can send while it runs.
  const delay = Number(process.env.FAKE_CLAUDE_DELAY_MS ?? 0);
  setTimeout(() => process.stdout.write(fixtureText().replace(HOLD_MARK, '')), delay);
}

const chunks = [];
process.stdin.on('data', (c) => chunks.push(c));
process.stdin.on('end', () => {
  // The CLAUDE* and ELAIA_* variables it was started with, so a test can see what a child gets.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => k.startsWith('CLAUDE') || k.startsWith('ELAIA_')),
  );
  const call = { args: process.argv.slice(2), cwd: process.cwd(), stdin: Buffer.concat(chunks).toString(), env };
  appendFileSync(process.env.FAKE_CLAUDE_LOG, `${JSON.stringify(call)}\n`);
  if (process.env.FAKE_CLAUDE_HANG) {
    // Never answers, like a stuck claude. Gives up after 2 minutes, so a failed test leaves
    // nothing running.
    setTimeout(() => process.exit(0), 120_000);
    return;
  }
  // A held turn answers only once this file exists, so a test can act while the turn runs.
  // holdBuilds(): only a Build turn (it names a pause file) waits; every other turn answers.
  const hold = process.env.FAKE_CLAUDE_HOLD;
  const free = process.env.FAKE_CLAUDE_HOLD_BUILDS === '1' && !process.env.ELAIA_PAUSE_FILE;
  if (!hold || free || existsSync(hold)) return reply();
  const [now, later] = fixtureText().split(HOLD_MARK);
  if (later !== undefined) process.stdout.write(now);
  const wait = setInterval(() => {
    if (!existsSync(hold)) return;
    clearInterval(wait);
    if (later === undefined) reply();
    else process.stdout.write(later);
  }, 20);
});

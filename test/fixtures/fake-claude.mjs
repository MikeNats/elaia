#!/usr/bin/env node
// A stand-in for `claude -p`: logs how it was called, then replays a recorded stream-json file.
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { clearInterval, clearTimeout, setInterval, setTimeout } from 'node:timers';

// A held turn prints the fixture's lines before this one at once, the rest once released.
const HOLD_MARK = '{"type":"fake_hold_here"}\n';

// The session this process resumes is gone. FAKE_CLAUDE_GONE: only that session is; without it,
// every resumed one is.
function resumeGone() {
  const at = process.argv.indexOf('--resume');
  const gone = process.env.FAKE_CLAUDE_GONE;
  return Boolean(
    at >= 0 && process.env.FAKE_CLAUDE_RESUME_FIXTURE && (!gone || process.argv[at + 1] === gone),
  );
}

// The recorded answer for this call. `first`: an open process's first message (only that one can find its session gone).
function fixtureText(first = true) {
  const resuming = first && resumeGone();
  const file = resuming ? process.env.FAKE_CLAUDE_RESUME_FIXTURE : process.env.FAKE_CLAUDE_FIXTURE;
  return readFileSync(file, 'utf8');
}

// This process's running totals, as real claude reports them on each result line.
let total = 0;
const running = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
};
const USAGE = {
  inputTokens: 'input_tokens',
  outputTokens: 'output_tokens',
  cacheReadInputTokens: 'cache_read_input_tokens',
  cacheCreationInputTokens: 'cache_creation_input_tokens',
};
const addTokens = (usage = {}) => {
  for (const [key, name] of Object.entries(USAGE)) running[key] += usage[name] ?? 0;
  return { 'claude-opus-5-5': { ...running } };
};
const withTotal = (text) =>
  text
    .split('\n')
    .map((line) => {
      if (!line.includes('"type":"result"')) return line;
      const result = JSON.parse(line);
      total += result.total_cost_usd ?? 0;
      return JSON.stringify({
        ...result,
        total_cost_usd: total,
        modelUsage: addTokens(result.usage),
      });
    })
    .join('\n');

function reply() {
  if (process.env.FAKE_CLAUDE_FAIL) {
    process.stderr.write('fake claude: something broke\n');
    process.exitCode = 1;
    return;
  }
  // A slow agent: the chat stays busy, so a test can send while it runs.
  const delay = Number(process.env.FAKE_CLAUDE_DELAY_MS ?? 0);
  setTimeout(() => process.stdout.write(withTotal(fixtureText().replace(HOLD_MARK, ''))), delay);
}

// The CLAUDE* and ELAIA_* variables it was started with, so a test can see what a child gets.
const startEnv = () =>
  Object.fromEntries(
    Object.entries(process.env).filter(([k]) => k.startsWith('CLAUDE') || k.startsWith('ELAIA_')),
  );

// Open mode (--input-format stream-json): one process, many user lines, one result per reply.
function openMode() {
  const hold = process.env.FAKE_CLAUDE_HOLD;
  // FAKE_CLAUDE_HOLD_EACH: a release lets one held turn go (its file is used up).
  const released = () => {
    if (!existsSync(hold)) return false;
    if (process.env.FAKE_CLAUDE_HOLD_EACH === '1') rmSync(hold, { force: true });
    return true;
  };
  // A line sent while it answers waits to be its own next turn, as real claude does when no
  // tool runs. FAKE_CLAUDE_ABSORB_STEER: it goes into the running turn instead.
  const absorb = process.env.FAKE_CLAUDE_ABSORB_STEER === '1';
  const later = [];
  let first = true;
  let busy = false;
  let eof = false;
  let timers = [];
  let session = '';
  const out = (text) => process.stdout.write(text);
  // FAKE_CLAUDE_EXIT_MS: a claude slow to exit once its input ends.
  const exitMs = Number(process.env.FAKE_CLAUDE_EXIT_MS ?? 0);
  const exit = () => setTimeout(() => process.exit(process.exitCode ?? 0), exitMs);
  const idle = () => {
    // A line that came while it answered: its own turn starts at once (a new init line).
    if (later.shift() !== undefined) return answer(false);
    busy = false;
    if (eof) exit();
  };
  const finish = (text, code) => {
    out(withTotal(text));
    if (code) {
      process.exitCode = code;
      return process.stdout.write('', () => process.exit(code));
    }
    idle();
  };
  const answer = (isFirst) => {
    if (process.env.FAKE_CLAUDE_FAIL) {
      process.stderr.write('fake claude: something broke\n');
      return process.exit(1);
    }
    if (process.env.FAKE_CLAUDE_HANG) {
      timers.push(setTimeout(() => process.exit(0), 120_000));
      return;
    }
    const text = fixtureText(isFirst);
    const gone = isFirst && resumeGone();
    session = /"session_id":"([^"]*)"/.exec(text)?.[1] ?? '';
    // FAKE_CLAUDE_RESUME_STAYS: the failed resume ends its turn, but this claude stays open.
    const code = gone && !process.env.FAKE_CLAUDE_RESUME_STAYS ? 1 : 0;
    const delay = Number(process.env.FAKE_CLAUDE_DELAY_MS ?? 0);
    const [now, rest] = text.split(HOLD_MARK);
    const held = hold && !released();
    if (held && rest !== undefined) {
      out(now);
      const wait = setInterval(() => {
        if (!released()) return;
        clearInterval(wait);
        finish(rest, code);
      }, 20);
      timers.push(wait);
    } else if (held) {
      const wait = setInterval(() => {
        if (!released()) return;
        clearInterval(wait);
        finish(text, code);
      }, 20);
      timers.push(wait);
    } else timers.push(setTimeout(() => finish(text.replace(HOLD_MARK, ''), code), delay));
  };
  const onUser = (line, msg) => {
    const blocks = Array.isArray(msg.message?.content) ? msg.message.content : [];
    const text = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
    const call = { args: process.argv.slice(2), cwd: process.cwd(), stdin: line, env: startEnv() };
    Object.assign(call, { text, raw: line, spawn: process.pid, ...(busy ? { steer: true } : {}) });
    Object.assign(call, tryWrites());
    appendFileSync(process.env.FAKE_CLAUDE_LOG, `${JSON.stringify(call)}\n`);
    if (busy) {
      if (!absorb) later.push(line);
      return;
    }
    busy = true;
    const isFirst = first;
    first = false;
    answer(isFirst);
  };
  const onInterrupt = (msg) => {
    if (process.env.FAKE_CLAUDE_DEAF_INTERRUPT === '1') return;
    for (const t of timers) {
      clearTimeout(t);
      clearInterval(t);
    }
    timers = [];
    const response = { subtype: 'success', request_id: msg.request_id };
    out(`${JSON.stringify({ type: 'control_response', response })}\n`);
    const result = {
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
      num_turns: 0,
      session_id: session,
      total_cost_usd: total,
      // What the stopped turn used so far.
      usage: { input_tokens: 7, output_tokens: 0 },
      modelUsage: addTokens({ input_tokens: 7, output_tokens: 0 }),
    };
    out(`${JSON.stringify(result)}\n`);
    idle();
  };
  const rl = createInterface({ input: process.stdin });
  rl.on('line', (line) => {
    if (line.trim() === '') return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.type === 'user') onUser(line, msg);
    else if (msg.type === 'control_request' && msg.request?.subtype === 'interrupt') onInterrupt(msg);
  });
  rl.on('close', () => {
    eof = true;
    if (!busy) exit();
  });
}

const at = process.argv.indexOf('--input-format');
if (at >= 0 && process.argv[at + 1] === 'stream-json') openMode();
else oneShot();

// FAKE_CLAUDE_TRY_WRITE: a JSON list of files it tries to write, as an agent would. The log says
// which went through ("ok") and which the lock blocked (the error code).
function tryWrites() {
  const files = JSON.parse(process.env.FAKE_CLAUDE_TRY_WRITE ?? '[]');
  if (files.length === 0) return {};
  const wrote = {};
  for (const f of files) {
    try {
      writeFileSync(f, 'agent was here');
      wrote[f] = 'ok';
    } catch (err) {
      wrote[f] = err.code;
    }
  }
  return { wrote };
}

function oneShot() {
  const chunks = [];
  process.stdin.on('data', (c) => chunks.push(c));
  process.stdin.on('end', () => {
    const env = startEnv();
    const call = { args: process.argv.slice(2), cwd: process.cwd(), stdin: Buffer.concat(chunks).toString(), env };
    appendFileSync(process.env.FAKE_CLAUDE_LOG, `${JSON.stringify(call)}\n`);
    if (process.env.FAKE_CLAUDE_HANG) {
      // Never answers, like a stuck claude. Gives up after 2 minutes, so a failed test leaves
      // nothing running.
      setTimeout(() => process.exit(0), 120_000);
      return;
    }
    // A held turn answers only once this file exists, so a test can act while the turn runs.
    const hold = process.env.FAKE_CLAUDE_HOLD;
    if (!hold || existsSync(hold)) return reply();
    const [now, later] = fixtureText().split(HOLD_MARK);
    if (later !== undefined) process.stdout.write(now);
    const wait = setInterval(() => {
      if (!existsSync(hold)) return;
      clearInterval(wait);
      if (later === undefined) reply();
      else process.stdout.write(later);
    }, 20);
  });
}

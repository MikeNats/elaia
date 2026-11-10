import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createApp } from '@/server/app';
import { settingsFrom } from '@/server/store/settings';
import { addCoAuthorHook } from '@/server/vscode/git/coAuthorHook';
import { installCli } from '@/server/services/memory/installElaiaCommand';
import { chatKey, MAIN_CHAT, type ScreenState, type LineAction, type ChatRef } from '@/shared';
import { createStore } from '@/server/store/saved';
import { tinyShop } from './tinyShop';

// The whole flow a person goes through, with no VS Code: add a project, tell its chat to set it up,
// ask it for a ticket, plan, coder, review, QA, Create the PR. Real workflow tool, real plugin
// (it must be on your PATH), real agent: it costs tokens and takes 30–60 minutes. It presses the
// right column's buttons like a person, and fails on silence (2 minutes with no button and nothing
// working). With no ticket by then, nothing more can happen: it stops. When a ticket chat asks
// you something, it answers as a quick person would.
// Run: `npm run test:e2e`. ELAIA_E2E_DIR=<folder> keeps the files, and a second run goes on.

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const DIR = process.env.ELAIA_E2E_DIR ?? mkdtempSync(path.join(tmpdir(), 'elaia-e2e-'));
const FEATURE =
  'Add a function farewell(name) to src/greet.js that returns "Goodbye, <name>!", with a test. Keep it tiny.';
// The main chat is plain Claude Code: it makes a ticket only when you ask for one.
const ASK_TICKET =
  "Make one ticket for this with this project's workflow tool, and stop there: the ticket's own " +
  `chat plans and builds it. Do not plan or build it here. The idea: ${FEATURE}`;
const SET_UP = 'set up this project';
const SILENCE_MS = 120_000;
// What a person types when a ticket chat asks: yes, and its own pick where there is a choice.
const PERSON_ANSWER = 'Yes, looks right. Where there is a choice, take your pick. Go on.';
const ANSWER_AFTER_MS = 15_000;
const MAX_ANSWERS = 6;
const LIMIT_MS = 100 * 60_000;
const TICK_MS = 8_000;

// Elaia's own setting defaults, as VS Code gives them with nothing set.
function defaultSettings() {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
    contributes: { configuration: unknown };
  };
  const all: Record<string, unknown> = {};
  for (const part of [pkg.contributes.configuration].flat() as {
    properties: Record<string, { default?: unknown }>;
  }[])
    for (const [key, v] of Object.entries(part.properties))
      all[key.replace(/^elaia\./, '')] = v.default;
  return settingsFrom({ inspect: (k) => ({ defaultValue: all[k] }) });
}

// What a person would press. Null: nothing the run presses.
function choose(buttons: LineAction[]): LineAction | null {
  return (
    buttons.find((b) => b.kind === 'start') ??
    buttons.find((b) => b.kind !== 'cancel' && b.kind !== 'close') ??
    null
  );
}

describe.skipIf(!process.env.ELAIA_E2E)('the whole flow, for real', () => {
  it('reaches Create the PR with no silence', { timeout: LIMIT_MS + 60_000 }, async () => {
    mkdirSync(DIR, { recursive: true });
    const repo = tinyShop(DIR);
    const root = path.join(DIR, 'store');
    const logFile = path.join(DIR, 'run.log');
    const t0 = Date.now();
    const problems: string[] = [];
    const log = (line: string) => {
      const out = `[${Math.round((Date.now() - t0) / 1000)}s] ${line}\n`;
      appendFileSync(logFile, out);
      process.stdout.write(out);
    };
    const problem = (line: string) => {
      problems.push(line);
      log(`!!! ${line}`);
    };
    let snap: ScreenState | null = null;
    const settings = defaultSettings();
    // ELAIA_E2E_WORKFLOW = {"plugin":…,"install":…}: a local build of the tool.
    const local = process.env.ELAIA_E2E_WORKFLOW;
    if (local) settings.defaultWorkflow = JSON.parse(local) as { plugin: string; install: string };
    const a = createApp({
      store: createStore(root),
      settings: () => settings,
      post: (m) => {
        if (m.type === 'snapshot') snap = m.snapshot;
        if (m.type === 'error') problem(`panel error: ${m.text}`);
      },
      notify: (text) => log(`notify: ${text.slice(0, 120)}`),
      now: () => new Date().toISOString(),
      gitHook: addCoAuthorHook,
    });
    installCli(root, path.join(ROOT, 'dist/elaia-cli.cjs'), process.execPath);
    log(`repo ${repo}, log ${logFile}`);

    const main: ChatRef = { project: repo, thread: MAIN_CHAT };
    const seen = new Map<string, number>();
    const threads = () => [MAIN_CHAT, ...a.store.threads.list(repo).filter((t) => t !== MAIN_CHAT)];
    const onScreen = (ref: ChatRef) => {
      const all = a.store.threads.read(ref);
      return all.slice(all.findLastIndex((e) => e.kind === 'cleared') + 1);
    };
    const short = (t: string) => (t.length > 40 ? `${t.slice(11, 40)}…` : t);

    // Every new chat line, short. Tool lines are only counted.
    function report() {
      for (const thread of threads()) {
        const ref = { project: repo, thread };
        const all = a.store.threads.read(ref);
        const from = seen.get(thread);
        if (from === undefined) void a.openThread(ref);
        let tools = 0;
        for (const e of all.slice(from ?? 0)) {
          if (e.kind === 'tool' || e.kind === 'tool-result') tools++;
          else {
            const buttons = (e.actions ?? []).map((x) => `[${x.label}]`).join(' ');
            log(
              `  ${short(thread)} · ${e.kind}: ${e.text.split('\n')[0]?.slice(0, 110)} ${buttons}`,
            );
          }
        }
        if (tools) log(`  ${short(thread)} · (${tools} tool lines)`);
        seen.set(thread, all.length);
      }
    }

    const buttonsOf = (ref: ChatRef) => (snap as ScreenState | null)?.buttons?.[chatKey(ref)];

    // A bare "ok" before the first Build, as a person may type: it must start nothing.
    async function typeOk(ref: ChatRef) {
      typedOk = true;
      log(`  >>> TYPE "ok" in ${short(ref.thread)}: it must start nothing`);
      await a.send(ref, 'ok');
      if (onScreen(ref).some((e) => e.kind === 'you' && e.text.startsWith('Build: ')))
        problem('a bare "ok" started a build');
    }

    async function press(ref: ChatRef, b: LineAction) {
      if (b.kind === 'start' && !typedOk) await typeOk(ref);
      log(`  >>> PRESS [${b.label}] in ${short(ref.thread)}`);
      const [slug = '', plan = ''] = b.value.split(':');
      if (b.kind === 'start') return a.startTicket({ project: repo, thread: b.value });
      if (b.kind === 'cut-epic') return a.cutTickets(repo, b.value);
      if (b.kind === 'approve-epic') return a.approveEpic(repo, slug, 'epic', plan);
      if (b.kind === 'approve-tickets') return a.approveEpic(repo, slug, 'ticket', plan);
      problem(`a button the run will not press: ${b.label}`);
    }

    // Close, as a person would: then the chat is in the repo and the store holds nothing more
    // of the ticket.
    async function closeIt() {
      const id = (snap as ScreenState | null)?.projects[0]?.tickets[0]?.id;
      if (!id) return problem('close: no ticket to close');
      const ref = { project: repo, thread: id };
      log(`  >>> PRESS [Close ticket] in ${short(id)}`);
      await a.closeTicket(ref);
      await a.refresh(repo);
      report();
      const chat = path.join(repo, '.elaia', 'chats', `${id}.jsonl`);
      if (a.ticket(ref)) problem('close: the ticket is still open');
      if (!existsSync(chat) || !readFileSync(chat, 'utf8').includes('Ticket closed'))
        problem('close: the chat is not in the repo');
      const stays = [a.store.threads.file(ref), a.store.runs.dir(ref)].filter((f) => existsSync(f));
      if (stays.length > 0 || a.store.notebooks.read(ref))
        problem(`close: the store still holds the ticket: ${stays.join(', ') || 'its notebook'}`);
      log(`CLOSED: ${id}`);
    }

    const pressed = new Set<string>();
    let typedOk = false;
    let setupAsked = onScreen(main).some((e) => e.kind === 'you' && e.text === SET_UP);
    let featureSent = onScreen(main).some((e) => e.kind === 'you' && e.text === ASK_TICKET);
    let quietSince: number | null = null;
    let done = false;
    let stopped = false;
    const answered = new Map<string, number>();

    // The ticket chat's last words are its own, nothing works and no button shows: it asked
    // something. Answered the way a quick person would, a few times at most per ticket.
    async function answerAsAPerson(tickets: { id: string }[]): Promise<boolean> {
      for (const { id } of tickets) {
        const ref = { project: repo, thread: id };
        const said = onScreen(ref).filter((e) => e.kind !== 'tool' && e.kind !== 'tool-result');
        const last = said.at(-1);
        if (!last || (last.kind !== 'agent' && last.kind !== 'question')) continue;
        const times = answered.get(id) ?? 0;
        if (times >= MAX_ANSWERS) continue;
        answered.set(id, times + 1);
        log(`  >>> ANSWER in ${short(id)}: ${PERSON_ANSWER}`);
        await a.send(ref, PERSON_ANSWER);
        report();
        return true;
      }
      return false;
    }

    // One pass: press each chat's buttons, send the feature once the tool is found, watch
    // silence.
    async function tick() {
      await a.refresh(repo);
      report();
      let anyButton = false;
      for (const thread of threads()) {
        const ref = { project: repo, thread };
        const buttons = buttonsOf(ref)?.buttons ?? [];
        if (buttons.length === 0) continue;
        anyButton = true;
        if (buttons.some((b) => b.kind === 'push')) {
          log(`SUCCESS: Create the PR in ${short(thread)}: ${buttonsOf(ref)?.says.join(' ')}`);
          done = true;
          return;
        }
        const key = `${thread}:${buttons.map((b) => b.value).join()}`;
        if (pressed.has(key)) continue;
        pressed.add(key);
        const button = choose(buttons);
        if (!button) problem(`buttons the run will not press in ${short(thread)}`);
        else await press(ref, button);
        report();
      }
      if (!setupAsked && onScreen(main).some((e) => e.text.includes(SET_UP))) {
        setupAsked = true;
        log('  >>> SEND "set up this project" to the main chat');
        await a.send(main, SET_UP);
        report();
      }
      if (!featureSent && a.store.projects.get(repo)?.tool) {
        featureSent = true;
        log('  >>> ASK the main chat for a ticket');
        await a.send(main, ASK_TICKET);
        report();
      }
      const s = snap as ScreenState | null;
      const tickets = s?.projects[0]?.tickets ?? [];
      const agents = (s?.busy.length ?? 0) + Object.values(s?.agents ?? {}).flat().length;
      const busy = agents > 0 || tickets.some((t) => t.working);
      if (anyButton || busy) {
        quietSince = null;
        return;
      }
      quietSince ??= Date.now();
      // A ticket chat plans with you: when it stops on its own words, it waits for your answer.
      if (Date.now() - quietSince >= ANSWER_AFTER_MS && (await answerAsAPerson(tickets))) {
        quietSince = null;
        return;
      }
      if (Date.now() - quietSince < SILENCE_MS) return;
      quietSince = null;
      // No ticket: nothing more can happen, so stop and say why.
      if (tickets.length === 0) {
        stopped = true;
        if (!featureSent) return problem('silence: the setup did not finish');
        const git = ['status', '--porcelain', '--', 'src', 'test'];
        const changed = execFileSync('git', git, { cwd: repo }).toString();
        return problem(
          changed.trim()
            ? `no ticket: the main chat changed files itself: ${changed.trim().replace(/\n/g, ', ')}`
            : 'no ticket: the main chat made none',
        );
      }
      const stages = tickets.map((t) => `${t.id} ${t.stage}`).join(' | ');
      problem(`silence for 2 minutes: no button, nothing working. Tickets: ${stages || 'none'}`);
      // Go on, to find what else breaks: ask what is next, as a person would.
      const ticket = tickets[0];
      if (ticket) await a.send({ project: repo, thread: ticket.id }, 'What is the next step?');
    }

    if (a.store.projects.list().some((p) => p.path === repo)) {
      a.load();
      for (const thread of threads())
        seen.set(thread, a.store.threads.read({ project: repo, thread }).length);
      log('going on with the run in this folder');
    } else await a.addProject(repo);
    report();
    while (!done && !stopped && Date.now() - t0 < LIMIT_MS) {
      await tick().catch((err: unknown) =>
        problem(`tick: ${err instanceof Error ? err.message : String(err)}`),
      );
      if (!done && !stopped) await new Promise((r) => setTimeout(r, TICK_MS));
    }
    // Every state change says one line in its ticket chat (his call, 2026-11-02): the coder and
    // the review starting at least.
    const MOVES = [/Coder started/, /Review started/];
    if (done)
      for (const thread of threads().filter((t) => t !== MAIN_CHAT)) {
        const said = onScreen({ project: repo, thread }).filter(
          (e) => e.shown && e.source === 'tool',
        );
        for (const move of MOVES)
          if (!said.some((e) => move.test(e.text)))
            problem(`no "${move.source}" line in ${short(thread)}`);
      }
    // A run report never shows in a ticket chat, and no chat holds a card.
    const toolName = new RegExp(a.workflowFor(repo).id, 'i');
    for (const thread of threads().filter((t) => t !== MAIN_CHAT))
      for (const e of onScreen({ project: repo, thread })) {
        const tool = e.shown && e.source === 'tool';
        if (tool && e.text.length > 400)
          problem(`a run report shows in ${short(thread)}: ${e.text.slice(0, 80)}`);
        if (tool && toolName.test(e.text))
          problem(`the tool's name shows in ${short(thread)}: ${e.text.slice(0, 80)}`);
        if (e.kind === 'approval') problem(`a card shows in ${short(thread)}: ${e.text}`);
      }
    // Each ticket's notebook tells its story; a ready ticket offers Create the PR, and says how
    // to test it.
    for (const t of a.store.notebooks.openTickets(repo)) {
      const ref = { project: repo, thread: t.id };
      const book = a.store.notebooks.read(ref);
      const story = (book?.history ?? []).map((l) => (l.kind === 'tool' ? l.stage : l.kind));
      log(`notebook ${short(t.id)}: ${story.join(' · ')}`);
      if (book?.stage !== 'ready') continue;
      const shown = buttonsOf(ref);
      if (!shown?.buttons.some((b) => b.kind === 'push'))
        problem(`no Create the PR for ${short(t.id)}`);
    }
    // No commit made during the run names an AI as co-author: the repo's hook removes it.
    const messages = execFileSync('git', ['log', '--all', '--format=%B'], {
      cwd: repo,
    }).toString();
    if (/^co-authored-by:.*(claude|anthropic|openai|gpt|codex|gemini|copilot)/im.test(messages))
      problem('a commit still names an AI as co-author');
    // ELAIA_E2E_CLOSE=1: then Close the ticket.
    if (done && process.env.ELAIA_E2E_CLOSE) await closeIt();
    a.dispose();
    expect(problems).toEqual([]);
    expect(done).toBe(true);
  });
});

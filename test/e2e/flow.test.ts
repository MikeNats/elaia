import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createApp, settingsFrom } from '@/app';
import { addCoAuthorHook } from '@/host/coAuthorHook';
import { installCli } from '@/memory';
import {
  cardKey,
  cardLine,
  PROJECT_THREAD,
  type Snapshot,
  type ThreadEntry,
  type ThreadRef,
} from '@/shared';
import { createStore } from '@/store';
import { tinyShop } from './tinyShop';

// The whole flow a person goes through, with no VS Code: add a project, the default workflow,
// setup, a feature, its ticket, plan, coder, review, QA, the Done card. Real workflow tool, real
// plugin, real agent: it costs tokens and takes 30–60 minutes. It presses cards like a person,
// answers one card in words, and fails on silence (2 minutes with no card and nothing working).
// Run: `npm run test:e2e`. ELAIA_E2E_DIR=<folder> keeps the files, and a second run goes on.

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const DIR = process.env.ELAIA_E2E_DIR ?? mkdtempSync(path.join(tmpdir(), 'elaia-e2e-'));
const FEATURE =
  'Add a function farewell(name) to src/greet.js that returns "Goodbye, <name>!", with a test. Keep it tiny.';
const SILENCE_MS = 120_000;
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
  return settingsFrom({ get: (k) => all[k], inspect: (k) => ({ defaultValue: all[k] }) });
}

// What a person would press. Null: a card the run does not press (a terminal step).
function choose(card: ThreadEntry): string | null {
  const labels = (card.actions ?? []).map((x) => x.label);
  if ((card.actions ?? []).some((x) => x.kind === 'terminal')) return null;
  const want = ['Use the default workflow', 'Trust', 'Set up', 'dyslexic', 'Keep', 'Keep all'];
  return (
    [...want, 'Skip', 'Start the coder'].find((w) => labels.includes(w)) ??
    labels.find((l) => !/^(No|Not now|Cancel|None|Change.*|Try again)$/.test(l)) ??
    null
  );
}

describe.skipIf(!process.env.ELAIA_E2E)('the whole flow, for real', () => {
  it(
    'reaches the Done card with one card at a time and no silence',
    { timeout: LIMIT_MS + 60_000 },
    async () => {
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
      let snap: Snapshot | null = null;
      const settings = defaultSettings();
      const a = createApp({
        store: createStore(root),
        settings: () => settings,
        post: (m) => {
          if (m.type === 'snapshot') snap = m.snapshot;
          if (m.type === 'error') problem(`panel error: ${m.text}`);
        },
        notify: (text) => log(`notify: ${text.slice(0, 120)}`),
        isLeader: () => true,
        now: () => new Date().toISOString(),
        gitHook: addCoAuthorHook,
      });
      installCli(root, path.join(ROOT, 'dist/elaia-cli.cjs'), process.execPath);
      log(`repo ${repo}, log ${logFile}`);

      const main: ThreadRef = { project: repo, thread: PROJECT_THREAD };
      const seen = new Map<string, number>();
      const threads = () => [
        PROJECT_THREAD,
        ...a.store.threads.list(repo).filter((t) => t !== PROJECT_THREAD),
      ];
      const onScreen = (ref: ThreadRef) => {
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

      // The guardrails card is answered in words, as a person may: they must press No guardrails.
      async function act(ref: ThreadRef, card: ThreadEntry, label: string) {
        if (card.text.includes('Guardrails')) {
          log(`  >>> TYPE "zero guardrails" in ${short(ref.thread)}`);
          await a.send(ref, 'zero guardrails');
          const said = onScreen(ref)
            .filter((e) => e.kind === 'you')
            .at(-1)?.text;
          if (said !== 'No guardrails')
            problem(`typed "zero guardrails" did not press No guardrails (last line: ${said})`);
          return;
        }
        const action = card.actions?.find((x) => x.label === label);
        if (!action) return;
        log(`  >>> PRESS [${label}] in ${short(ref.thread)}`);
        if (action.kind === 'reply') return a.send(ref, action.value);
        if (action.kind === 'allow') return a.allow(ref, action.value);
        await a.press(ref, card, action);
      }

      const pressed = new Set<string>();
      let featureSent = onScreen(main).some((e) => e.kind === 'you' && e.text === FEATURE);
      let quietSince: number | null = null;
      let done = false;

      // One pass: act on each chat's open card, send the feature once setup ends, watch silence.
      async function tick() {
        await a.refresh(repo);
        report();
        let anyCard = false;
        for (const thread of threads()) {
          const ref = { project: repo, thread };
          const list = onScreen(ref);
          const { open } = cardLine(list);
          const card = list[open];
          if (!card) continue;
          anyCard = true;
          if (card.actions?.some((x) => x.kind === 'push')) {
            log(`SUCCESS: the Done card in ${short(thread)}: ${card.text.replace(/\n/g, ' ')}`);
            done = true;
            return;
          }
          if (pressed.has(cardKey(card))) continue;
          pressed.add(cardKey(card));
          const label = choose(card);
          if (!label) problem(`a card the run will not press: ${card.text.slice(0, 120)}`);
          else await act(ref, card, label);
          report();
        }
        if (!featureSent && onScreen(main).some((e) => e.text.startsWith('Setup is complete'))) {
          featureSent = true;
          log('  >>> SEND the feature to the main chat');
          await a.send(main, FEATURE);
          report();
        }
        const s = snap as Snapshot | null;
        const tickets = s?.projects[0]?.tickets ?? [];
        const agents = (s?.busy.length ?? 0) + Object.values(s?.agents ?? {}).flat().length;
        const busy = agents > 0 || tickets.some((t) => t.working);
        if (anyCard || busy) {
          quietSince = null;
          return;
        }
        quietSince ??= Date.now();
        if (Date.now() - quietSince < SILENCE_MS) return;
        quietSince = null;
        const stages = tickets.map((t) => `${t.id} ${t.stage}`).join(' | ');
        problem(`silence for 2 minutes: no card, nothing working. Tickets: ${stages || 'none'}`);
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
      while (!done && Date.now() - t0 < LIMIT_MS) {
        await tick().catch((err: unknown) =>
          problem(`tick: ${err instanceof Error ? err.message : String(err)}`),
        );
        if (!done) await new Promise((r) => setTimeout(r, TICK_MS));
      }
      // The ticket chats stay quiet: status lines are for the right panel only.
      const STATUS =
        /^(Ticket found|Stage: |Coder started|Commit: |Checks passed|QA AC-|Review: |Review clean|Review started|QA started)/;
      for (const thread of threads().filter((t) => t !== PROJECT_THREAD))
        for (const e of onScreen({ project: repo, thread }))
          if (e.shown && e.source === 'tool' && STATUS.test(e.text))
            problem(`a status line shows in ${short(thread)}: ${e.text}`);
      // A run report never shows in a ticket chat, and the Done card says how to test it.
      const toolName = new RegExp(a.workflowFor(repo).id, 'i');
      for (const thread of threads().filter((t) => t !== PROJECT_THREAD))
        for (const e of onScreen({ project: repo, thread })) {
          const tool = e.shown && e.source === 'tool';
          // A card (the Done card lists its test steps) may be long; a plain line may not.
          if (tool && !e.actions?.length && e.text.length > 400)
            problem(`a run report shows in ${short(thread)}: ${e.text.slice(0, 80)}`);
          const asks = e.actions?.some((x) => x.kind === 'tool-answer' || x.kind === 'terminal');
          if (tool && !asks && toolName.test(e.text))
            problem(`the tool's name shows in ${short(thread)}: ${e.text.slice(0, 80)}`);
          const done = e.actions?.some((x) => x.kind === 'push');
          if (done && !/How to test it by hand|No checks were written/.test(e.text))
            problem(`the Done card has no test steps in ${short(thread)}`);
        }
      // No commit made during the run names an AI as co-author: the repo's hook removes it.
      const messages = execFileSync('git', ['log', '--all', '--format=%B'], {
        cwd: repo,
      }).toString();
      if (/^co-authored-by:.*(claude|anthropic|openai|gpt|codex|gemini|copilot)/im.test(messages))
        problem('a commit still names an AI as co-author');
      a.dispose();
      expect(problems).toEqual([]);
      expect(done).toBe(true);
    },
  );
});

import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createApp, settingsFrom } from '@/server/app';
import { addCoAuthorHook } from '@/server/vscode/git/coAuthorHook';
import { installCli } from '@/server/services/memory';
import {
  cardKey,
  cardLine,
  MAIN_CHAT,
  chatKey,
  type ScreenState,
  type ChatLine,
  type ChatRef,
} from '@/shared';
import { createStore } from '@/server/store/saved';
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
// ELAIA_E2E_INSPECT=1: Inspect is on in the ticket chat. During the Build the run presses Pause,
// asks about a line while paused, then Continue, and checks the coder really waited.
const INSPECT = process.env.ELAIA_E2E_INSPECT === '1';
const HOLD_MS = 180_000;
const INSPECT_TICK_MS = 2_000;

interface RawLine {
  type?: string;
  parent_tool_use_id?: string | null;
  timestamp?: string;
  message?: { content?: unknown; usage?: Record<string, unknown> };
}

// A chat's raw stream lines, from byte `from`, that the chat's agents (its coder) wrote.
function coderLines(file: string, from: number): RawLine[] {
  return readFileSync(file)
    .subarray(from)
    .toString('utf8')
    .split('\n')
    .flatMap((raw) => {
      try {
        const l = JSON.parse(raw) as RawLine;
        return l.parent_tool_use_id && Array.isArray(l.message?.content) ? [l] : [];
      } catch {
        return [];
      }
    });
}

interface CoderCall {
  kind: 'use' | 'result';
  id: string;
  at: number;
}

// The coder's tool calls and their results, with times.
function coderCalls(file: string, from: number): CoderCall[] {
  return coderLines(file, from).flatMap((l) =>
    (l.message!.content as { type?: string; id?: string; tool_use_id?: string }[]).flatMap(
      (b): CoderCall[] => {
        const at = Date.parse(l.timestamp ?? '');
        if (l.type === 'assistant' && b.type === 'tool_use' && b.id)
          return [{ kind: 'use', id: b.id, at }];
        if (l.type === 'user' && b.type === 'tool_result' && b.tool_use_id)
          return [{ kind: 'result', id: b.tool_use_id, at }];
        return [];
      },
    ),
  );
}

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

// What a person would press. Null: a card the run does not press.
function choose(card: ChatLine): string | null {
  const labels = (card.actions ?? []).map((x) => x.label);
  const want = ['Use the default workflow', 'Trust', 'Set up', 'dyslexic', 'Keep', 'Keep all'];
  return (
    [...want, 'Skip', 'Build'].find((w) => labels.includes(w)) ??
    labels.find((l) => !/^(No|Not now|Cancel|None|Change.*|Try again)$/.test(l)) ??
    null
  );
}

// A file of the repo, outside its dot folders, that holds `text`.
function inRepo(dir: string, text: string): boolean {
  return readdirSync(dir, { withFileTypes: true }).some((f) => {
    if (f.name.startsWith('.') || f.name === 'node_modules') return false;
    const p = path.join(dir, f.name);
    return f.isDirectory() ? inRepo(p, text) : readFileSync(p, 'utf8').includes(text);
  });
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
      let snap: ScreenState | null = null;
      const settings = defaultSettings();
      // ELAIA_E2E_WORKFLOW = {"plugin":…,"install":…}: a local build of the tool, not the default
      // install from GitHub (it would replace your own global copy).
      const local = process.env.ELAIA_E2E_WORKFLOW;
      if (local)
        settings.defaultWorkflow = JSON.parse(local) as { plugin: string; install: string };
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

      const main: ChatRef = { project: repo, thread: MAIN_CHAT };
      const seen = new Map<string, number>();
      const threads = () => [
        MAIN_CHAT,
        ...a.store.threads.list(repo).filter((t) => t !== MAIN_CHAT),
      ];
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

      // Two cards are answered in words, as a person may: the guardrails card by its button's
      // name, and the first Build card first by a bare "ok", which must start nothing.
      async function act(ref: ChatRef, card: ChatLine, label: string) {
        if (card.text.includes('Guardrails')) {
          log(`  >>> TYPE "No guardrails" in ${short(ref.thread)}`);
          await a.send(ref, 'No guardrails');
          const said = onScreen(ref)
            .filter((e) => e.kind === 'you')
            .at(-1)?.text;
          if (said !== 'No guardrails')
            problem(`typed "No guardrails" did not press it (last line: ${said})`);
          return;
        }
        let now = card;
        if (label === 'Build' && !typedOk) {
          typedOk = true;
          log(`  >>> TYPE "ok" in ${short(ref.thread)}: it must start nothing`);
          await a.send(ref, 'ok');
          if (onScreen(ref).some((e) => e.kind === 'you' && e.text.startsWith('Build: ')))
            problem('a bare "ok" started a build');
          now = onScreen(ref)[cardLine(onScreen(ref)).open] ?? card;
          if (!now.actions?.some((x) => x.kind === 'start'))
            problem('after "ok" the Build card is gone');
        }
        const action = now.actions?.find((x) => x.label === label);
        if (!action) return;
        log(`  >>> PRESS [${label}] in ${short(ref.thread)}`);
        if (action.kind === 'reply') return a.send(ref, action.value);
        if (action.kind === 'allow') return a.allow(ref, action.value);
        await a.press(ref, now, action);
      }

      // Close, as a person would: Keep on each rules card, then the chat is in the repo and the
      // store holds nothing more of the ticket.
      async function closeIt() {
        const id = (snap as ScreenState | null)?.projects[0]?.tickets[0]?.id;
        if (!id) return problem('close: no ticket to close');
        const ref = { project: repo, thread: id };
        const rule = process.env.ELAIA_E2E_RULE;
        if (rule) execFileSync('sh', ['-c', rule.split('{id}').join(id)], { cwd: repo });
        log(`  >>> PRESS [Close ticket] in ${short(id)}`);
        await a.closeTicket(ref);
        let kept: string | null = null;
        for (let n = 0; n < 20; n++) {
          const list = onScreen(ref);
          const card = list[cardLine(list).open];
          if (!card?.actions?.some((x) => x.kind === 'keep-rules')) break;
          kept ??= /^1\. From (?:you|an agent): (.+?)(?: — kept)?$/m.exec(card.text)?.[1] ?? null;
          await act(ref, card, 'Keep');
        }
        if (rule && !kept) problem('close: no rules card came');
        await a.refresh(repo);
        report();
        const chat = path.join(repo, '.elaia', 'chats', `${id}.jsonl`);
        if (a.ticket(ref)) problem('close: the ticket is still open');
        if (!existsSync(chat) || !readFileSync(chat, 'utf8').includes('Ticket closed'))
          problem('close: the chat is not in the repo');
        const stays = [a.store.threads.file(ref), a.store.runs.dir(ref)].filter((f) =>
          existsSync(f),
        );
        if (stays.length > 0 || a.store.notebooks.read(ref))
          problem(`close: the store still holds the ticket: ${stays.join(', ') || 'its notebook'}`);
        if (kept && !inRepo(repo, kept))
          problem(`close: the kept rule is not in the repo: ${kept}`);
        log(`CLOSED: ${id}${kept ? `, kept: ${kept}` : ''}`);
      }

      // Inspect: on once the ticket shows; one Pause during the Build, with a question.
      const watch = {
        ref: null as ChatRef | null,
        pausedAt: 0,
        logAt: 0,
        asked: false,
        continuedAt: 0,
        notedWhileBuilding: 0,
        helperSeen: false,
      };
      async function inspectTick(ref: ChatRef) {
        if (!watch.ref) {
          watch.ref = ref;
          log(`  >>> Inspect ON in ${short(ref.thread)}`);
          return a.inspect(ref, true);
        }
        const saved = a.store.inspect.get(ref);
        const building = (snap as ScreenState | null)?.busy.includes(chatKey(ref)) ?? false;
        const noted = saved.moments.filter((m) => m.note).length;
        if (building) watch.notedWhileBuilding = Math.max(watch.notedWhileBuilding, noted);
        const file = a.store.runs.chatLog(ref);
        // The chat's own agent (its coder) runs now: the only time Pause can hold it.
        const helper = ((snap as ScreenState | null)?.agents?.[chatKey(ref)] ?? []).length > 0;
        if (building && helper) watch.helperSeen = true;
        // Pause once the coder writes code: a key moment came while the chat's coder runs.
        if (!watch.pausedAt && building && helper && saved.moments.length > 0) {
          watch.logAt = statSync(file).size;
          await a.inspectControl(ref, 'pause');
          // A refused Pause only writes a note: without this, the hold check would prove nothing.
          if (!a.store.inspect.paused(ref)) problem('Pause was refused: no pause file');
          watch.pausedAt = Date.now();
          return log(`  >>> PAUSE in ${short(ref.thread)}`);
        }
        if (!watch.pausedAt || watch.continuedAt) return;
        const target = saved.moments.at(-1)?.files[0]?.path;
        if (!watch.asked && target) {
          watch.asked = true;
          log(`  >>> ASK about ${target}, line 1, while paused`);
          await a.inspectComment(ref, { file: target, line: 1, text: 'What does this line do?' });
          if (!a.store.inspect.get(ref).comments.at(-1)?.answer)
            problem('Inspect gave no answer while the Build was paused');
          if (!a.store.inspect.paused(ref)) problem('the pause ended while Inspect answered');
        }
        if (Date.now() - watch.pausedAt < HOLD_MS) return;
        // A call the coder started after Pause must not have run: it waits for Continue.
        const calls = coderCalls(file, watch.logAt);
        const after = calls.filter((c) => c.kind === 'use' && c.at > watch.pausedAt);
        const ran = after.filter((u) => calls.some((c) => c.kind === 'result' && c.id === u.id));
        if (ran.length > 0) problem(`the coder ran ${ran.length} new step(s) while paused`);
        // No call started while paused: nothing was held, so the hold is not proven.
        if (after.length === 0) problem('no coder call waited while paused');
        const held = Math.round((Date.now() - watch.pausedAt) / 1000);
        log(`  pause held ${after.length} new call(s) for ${held} s`);
        await a.inspectControl(ref, 'continue');
        watch.continuedAt = Date.now();
        log('  >>> CONTINUE');
      }

      function inspectChecks() {
        const ref = watch.ref;
        if (!ref) return problem('Inspect was never switched on');
        const saved = a.store.inspect.get(ref);
        // No coder of the chat's own in the whole Build: the tool ran it inside one command.
        if (!watch.helperSeen)
          problem('the coder never ran as the chat helper (is the tool fix live?)');
        if (!watch.continuedAt) problem('Inspect never paused and went on');
        if (watch.notedWhileBuilding === 0) problem('no Inspect note was written during the Build');
        if (a.store.inspect.paused(ref)) problem('a pause file is left after the run');
        const chat = saved.session ? a.store.sessions.get(ref, saved.session.folder) : null;
        if (!saved.session || saved.session.id === chat)
          problem('Inspect has no session of its own');
        for (const m of saved.moments)
          if (m.note && /interrupt/i.test(m.note))
            problem(`a note says the coder was interrupted: ${m.note.slice(0, 80)}`);
        const first = coderLines(a.store.runs.chatLog(ref), 0).find(
          (l) => l.type === 'assistant' && Date.parse(l.timestamp ?? '') > watch.continuedAt,
        );
        const cached = first?.message?.usage?.cache_read_input_tokens ?? '?';
        log(
          `Inspect: ${saved.moments.length} moments, ${saved.moments.filter((m) => m.note).length} notes`,
        );
        log(`the coder's first call after Continue read ${String(cached)} cached tokens`);
      }

      const pressed = new Set<string>();
      let typedOk = false;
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
        const s = snap as ScreenState | null;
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
      // A press waits for its whole turn, a Build too: Inspect is watched on its own timer.
      let watching: Promise<void> | null = null;
      const inspectTimer = !INSPECT
        ? null
        : setInterval(() => {
            const shown = (snap as ScreenState | null)?.projects[0]?.tickets[0];
            if (watching || !shown) return;
            watching = inspectTick({ project: repo, thread: shown.id })
              .catch((err: unknown) =>
                problem(`inspect: ${err instanceof Error ? err.message : String(err)}`),
              )
              .finally(() => (watching = null));
          }, INSPECT_TICK_MS);
      while (!done && Date.now() - t0 < LIMIT_MS) {
        await tick().catch((err: unknown) =>
          problem(`tick: ${err instanceof Error ? err.message : String(err)}`),
        );
        if (!done) await new Promise((r) => setTimeout(r, TICK_MS));
      }
      if (inspectTimer) clearInterval(inspectTimer);
      await watching;
      // The ticket chats stay quiet: status lines are for the right panel only.
      const STATUS =
        /^(Ticket found|Stage: |Coder started|Commit: |Checks passed|QA AC-|Review: |Review clean|Review started|QA started)/;
      for (const thread of threads().filter((t) => t !== MAIN_CHAT))
        for (const e of onScreen({ project: repo, thread }))
          if (e.shown && e.source === 'tool' && STATUS.test(e.text))
            problem(`a status line shows in ${short(thread)}: ${e.text}`);
      // A run report never shows in a ticket chat, and the Done card says how to test it.
      const toolName = new RegExp(a.workflowFor(repo).id, 'i');
      for (const thread of threads().filter((t) => t !== MAIN_CHAT))
        for (const e of onScreen({ project: repo, thread })) {
          const tool = e.shown && e.source === 'tool';
          // A card (the Done card lists its test steps) may be long; a plain line may not.
          if (tool && !e.actions?.length && e.text.length > 400)
            problem(`a run report shows in ${short(thread)}: ${e.text.slice(0, 80)}`);
          const asks = e.actions?.some((x) => x.kind === 'tool-answer');
          if (tool && !asks && toolName.test(e.text))
            problem(`the tool's name shows in ${short(thread)}: ${e.text.slice(0, 80)}`);
          const done = e.actions?.some((x) => x.kind === 'push');
          if (done && !/How to test it by hand|No checks were written/.test(e.text))
            problem(`the Done card has no test steps in ${short(thread)}`);
        }
      // Each ticket's notebook tells its story; a ready ticket shows one Done card.
      for (const t of a.store.notebooks.openTickets(repo)) {
        const ref = { project: repo, thread: t.id };
        const book = a.store.notebooks.read(ref);
        const story = (book?.history ?? []).map((l) =>
          l.kind === 'tool'
            ? l.stage
            : l.kind === 'press'
              ? `[${l.step}]`
              : l.kind === 'card'
                ? `card ${l.name}`
                : l.kind,
        );
        log(`notebook ${short(t.id)}: ${story.join(' · ')}`);
        if (book?.stage !== 'ready') continue;
        if (!book.history.some((l) => l.kind === 'press' && l.step === 'build'))
          problem(`no Build press in the notebook of ${short(t.id)}`);
        const list = onScreen(ref);
        const { open, waiting } = cardLine(list);
        const names = [open, ...waiting].map((i) => list[i]?.card);
        if (names.filter((n) => n === 'done').length !== 1)
          problem(`not one Done card in ${short(t.id)}: ${names.join(', ')}`);
      }
      // No commit made during the run names an AI as co-author: the repo's hook removes it.
      const messages = execFileSync('git', ['log', '--all', '--format=%B'], {
        cwd: repo,
      }).toString();
      if (/^co-authored-by:.*(claude|anthropic|openai|gpt|codex|gemini|copilot)/im.test(messages))
        problem('a commit still names an AI as co-author');
      // Before Close: Close deletes Inspect's record and the chat's raw log.
      if (INSPECT) inspectChecks();
      // ELAIA_E2E_CLOSE=1: then Close the ticket. ELAIA_E2E_RULE: a shell command that makes the
      // tool learn one rule first ({id}: the ticket), so its card shows.
      if (done && process.env.ELAIA_E2E_CLOSE) await closeIt();
      a.dispose();
      expect(problems).toEqual([]);
      expect(done).toBe(true);
    },
  );
});

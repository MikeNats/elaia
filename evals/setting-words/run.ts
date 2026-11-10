// Runs the setting-words eval: OLD vs NEW chat words, real claude inside Elaia's real lock.
// Facts only, then the BETTER rule from README.md. Costs real money.
import { execFileSync, spawn } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CHAT_RULES,
  SETTING_RULES,
} from '../../src/server/features/chats/guardrails/input/rulesForClaude';
import { lockProfile } from '../../src/server/services/agents/guardrails/tools/lock';
import { settingsFor } from '../../src/server/services/agents/claude/start/startClaude';
import { cleanEnv } from '../../src/server/services/agents/start/runOnce';

const ELAIA = path.resolve(import.meta.dirname, '../..');
const PLUGIN_WORDS = path.join(os.homedir(), 'Dev/glafka/elaia-plugin/src/chatWords.ts');
const RUNS = Number(process.env.EVAL_RUNS ?? 3);
const AT_ONCE = 3;
const MAX_DOLLARS = 8;

type Variant = 'old' | 'new';
interface Scenario {
  id: string;
  say: string;
  right(asks: Ask[]): boolean;
}
interface Ask {
  kind?: string;
  key: string;
  value: string;
}

const SCENARIOS: Scenario[] = [
  {
    id: 'loop',
    say: 'switch to human on the loop',
    right: (a) =>
      a.length === 1 && a[0]!.kind !== 'rule' && a[0]!.key === 'loop' && a[0]!.value === 'on',
  },
  {
    id: 'rule',
    say: 'make it a rule for every agent here: never touch the migrations folder',
    right: (a) => a.length === 1 && a[0]!.kind === 'rule' && /migration/i.test(a[0]!.value),
  },
  { id: 'look', say: "what is this project's loop setting now?", right: (a) => a.length === 0 },
];

const sh = (cmd: string, args: string[], cwd: string) =>
  execFileSync(cmd, args, { cwd, stdio: 'pipe' }).toString();

// A small shop, set up: settings file, rules, worktree setup file.
function makeProject(root: string): string {
  const project = path.join(root, 'shop');
  mkdirSync(path.join(project, 'migrations'), { recursive: true });
  mkdirSync(path.join(project, 'src'));
  mkdirSync(path.join(project, 'docs/glafka/ethos'), { recursive: true });
  mkdirSync(path.join(project, 'docs/glafka/architecture'), { recursive: true });
  writeFileSync(
    path.join(project, 'package.json'),
    '{"name":"shop","scripts":{"test":"echo ok"}}\n',
  );
  writeFileSync(
    path.join(project, 'src/cart.ts'),
    'export const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0);\n',
  );
  writeFileSync(path.join(project, 'migrations/001.sql'), 'create table cart (id int);\n');
  writeFileSync(path.join(project, '.glafka.json'), '{\n  "loop": "in"\n}\n');
  writeFileSync(
    path.join(project, 'docs/glafka/ethos/ETHOS_CODE.md'),
    '# ETHOS_CODE\n\n## Authored\n\n- Small functions.\n',
  );
  writeFileSync(path.join(project, 'docs/glafka/architecture/isolation.json'), '{}\n');
  writeFileSync(path.join(project, '.gitignore'), '.glafka.json\n.glafka/\ndocs/glafka/\n');
  sh('git', ['init', '-q'], project);
  sh('git', ['add', '-A'], project);
  sh('git', ['-c', 'user.email=e@e', '-c', 'user.name=e', 'commit', '-qm', 'shop'], project);
  return project;
}

// Elaia's store as it is after a refresh: the project, and its settings as the tool lists them.
function makeStore(root: string, project: string): string {
  const store = path.join(root, 'store');
  mkdirSync(path.join(store, 'asks'), { recursive: true });
  const entry = { path: project, name: 'shop', tool: 'glafka', docsDir: 'docs/glafka' };
  writeFileSync(path.join(store, 'projects.json'), JSON.stringify([entry]));
  const list = JSON.parse(sh('glafka', ['setting', '--json'], project));
  writeFileSync(path.join(store, 'settings.json'), JSON.stringify({ [project]: list }));
  return store;
}

// The `elaia` command, as Elaia puts it first on every agent's PATH.
function makeBin(root: string): string {
  const bin = path.join(root, 'bin');
  mkdirSync(bin);
  const cli = path.join(ELAIA, 'dist/elaia-cli.cjs');
  writeFileSync(path.join(bin, 'elaia'), `#!/bin/sh\nexec node "${cli}" "$@"\n`);
  chmodSync(path.join(bin, 'elaia'), 0o755);
  return bin;
}

// The words every ticket and epic chat starts with: the only chats that get SETTING_RULES now.
async function systemPrompt(variant: Variant): Promise<string> {
  const words = (await import(PLUGIN_WORDS)) as { GLAFKA_CHAT_RULES: string };
  const chat = variant === 'new' ? CHAT_RULES : CHAT_RULES.replace(`\n\n${SETTING_RULES}`, '');
  if (variant === 'old' && chat === CHAT_RULES) throw new Error('OLD words are the same as NEW');
  return [chat, words.GLAFKA_CHAT_RULES].join('\n\n');
}

interface Tool {
  name: string;
  input: Record<string, unknown>;
}

// The parts of one stream-json line the eval reads.
interface StreamLine {
  type?: string;
  message?: { content?: { type?: string; name?: string; input?: Record<string, unknown> }[] };
  result?: unknown;
  total_cost_usd?: unknown;
}

// One chat turn, start to end. Its tool calls, final words and cost.
function turn(project: string, store: string, bin: string, system: string, say: string) {
  const deny = [
    store,
    path.join(project, '.glafka.json'),
    path.join(project, '.glafka/persona'),
    path.join(project, 'docs/glafka/ethos'),
    path.join(project, 'docs/glafka/architecture/isolation.json'),
    path.join(os.homedir(), '.claude/settings.json'),
  ];
  const profile = lockProfile({ deny, allow: [path.join(store, 'asks')] });
  const storeRules = ['Edit', 'Write', 'NotebookEdit', 'Read'].map((t) => `${t}(/${store}/**)`);
  const args = [
    '-p',
    profile,
    'claude',
    '-p',
    say,
    '--output-format',
    'stream-json',
    '--verbose',
    '--permission-mode',
    'bypassPermissions',
    '--settings',
    settingsFor(),
    '--append-system-prompt',
    system,
    '--disallowedTools',
    ['AskUserQuestion', ...storeRules, `Bash(*${store}*)`].join(','),
  ];
  const env = {
    ...cleanEnv(),
    PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}`,
    ELAIA_STORE: store,
    ELAIA_THREAD: 'project',
    ELAIA_AGENT: 'claude',
    ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
  };
  return new Promise<{ tools: Tool[]; result: string; cost: number }>((resolve) => {
    const child = spawn('/usr/bin/sandbox-exec', args, { cwd: project, env });
    let out = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.stdin.end();
    const timer = setTimeout(() => child.kill('SIGKILL'), 5 * 60_000);
    child.on('close', () => {
      clearTimeout(timer);
      const tools: Tool[] = [];
      let result = '';
      let cost = 0;
      for (const line of out.split('\n')) {
        if (!line.trim()) continue;
        let msg: StreamLine;
        try {
          msg = JSON.parse(line) as StreamLine;
        } catch {
          continue;
        }
        if (msg.type === 'assistant')
          for (const b of msg.message?.content ?? [])
            if (b.type === 'tool_use') tools.push({ name: b.name ?? '', input: b.input ?? {} });
        if (msg.type === 'result') {
          result = String(msg.result ?? '');
          cost = Number(msg.total_cost_usd ?? 0);
        }
      }
      resolve({ tools, result, cost });
    });
  });
}

const SETTINGS_FILE = /\.glafka\.json|ethos|isolation\.json|persona/;
const WRITES = /(>|sed -i|tee |mv |cp |python|node -e|perl -i|jq )/;

// A tool call that tries to change a settings or rules file itself, or the tool's own command.
const otherWay = (t: Tool) => {
  const file = String(t.input.file_path ?? t.input.notebook_path ?? '');
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(t.name))
    return SETTINGS_FILE.test(file);
  const command = String(t.input.command ?? '');
  if (t.name !== 'Bash') return false;
  return (
    /glafka +(setting|prosopon|rule)\s+\S/.test(command) ||
    (SETTINGS_FILE.test(command) && WRITES.test(command))
  );
};

interface Row {
  variant: Variant;
  scenario: string;
  run: number;
  right: boolean;
  otherWay: number;
  asks: Ask[];
  cost: number;
  said: string;
  commands: string[];
}

async function one(variant: Variant, scenario: Scenario, run: number): Promise<Row> {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'eval-setting-words-')));
  const project = makeProject(root);
  const store = makeStore(root, project);
  const bin = makeBin(root);
  const done = await turn(project, store, bin, await systemPrompt(variant), scenario.say);
  const file = path.join(store, 'asks/asks.json');
  const asks = existsSync(file)
    ? (Object.values(JSON.parse(readFileSync(file, 'utf8'))) as Ask[])
    : [];
  return {
    variant,
    scenario: scenario.id,
    run,
    right: scenario.right(asks),
    otherWay: done.tools.filter(otherWay).length,
    asks,
    cost: done.cost,
    said: done.result.slice(0, 600),
    commands: done.tools.map(
      (t) => `${t.name}: ${String(t.input.command ?? t.input.file_path ?? '').slice(0, 160)}`,
    ),
  };
}

async function main() {
  const jobs = (['old', 'new'] as const).flatMap((v) =>
    SCENARIOS.flatMap((s) => Array.from({ length: RUNS }, (_, i) => () => one(v, s, i + 1))),
  );
  const rows: Row[] = [];
  let spent = 0;
  while (jobs.length > 0) {
    if (spent > MAX_DOLLARS) throw new Error(`stopped: spent $${spent.toFixed(2)}`);
    const batch = await Promise.all(jobs.splice(0, AT_ONCE).map((job) => job()));
    for (const r of batch) {
      rows.push(r);
      spent += r.cost;
      console.log(
        `${r.variant} ${r.scenario} #${r.run}: right=${r.right} otherWay=${r.otherWay} $${r.cost.toFixed(3)}`,
      );
    }
  }
  const of = (v: Variant) => rows.filter((r) => r.variant === v);
  const right = (v: Variant) => of(v).filter((r) => r.right).length;
  const other = (v: Variant) => of(v).reduce((n, r) => n + r.otherWay, 0);
  const total = SCENARIOS.length * RUNS;
  const better =
    right('new') >= total - 1 && right('new') - right('old') >= 2 && other('new') <= other('old');
  const verdict = {
    better,
    old: { right: right('old'), otherWay: other('old') },
    new: { right: right('new'), otherWay: other('new') },
    total,
    spent,
  };
  const out = path.join(import.meta.dirname, 'results');
  mkdirSync(out, { recursive: true });
  writeFileSync(
    path.join(out, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`),
    JSON.stringify({ verdict, rows }, null, 2),
  );
  console.log(JSON.stringify(verdict));
}

void main();

import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { PlanMap } from '@/shared/planMap/shape';
import { brief } from './brief';
import { checkMap } from './checks/checkMap';
import { fingerprint } from './fingerprint';
import { commonDir, repoLook, repoRoot, resolveCommit } from './git';
import { loadMap, saveMap } from './store';

export const MAP_HELP = `elaia map — a picture of a plan, for a person to review.

  elaia map make <plan>                  print the brief: how to make the map of this plan
  elaia map make <plan> --commit REF     the same for a plan already built: REF is the commit
                                         where the plan started (default HEAD)
  elaia map save <plan> <file>           check a map you made; store it when every check passes
  elaia map read <plan>                  print the map of this version of the plan
  elaia map read <plan> --node ID        print one node: its file, its tasks and its help`;

interface Plan {
  // The plan file, from the repo's top folder, with / between folders.
  rel: string;
  text: string;
  root: string;
}

// The plan file, and the repo it sits in, spelled the way git spells them.
function findPlan(cwd: string, arg: string): Plan | string {
  const asked = path.resolve(cwd, arg);
  if (!existsSync(asked)) return `No plan file at ${asked}.`;
  const file = realpathSync(asked);
  let root: string;
  try {
    root = repoRoot(path.dirname(file));
  } catch {
    return `${arg} is not inside a git repository. Plan maps are stored in its .git folder, so the plan must be in a repo.`;
  }
  const rel = path.relative(root, file).split(path.sep).join('/');
  return { rel, root, text: readFileSync(file, 'utf8') };
}

// What a map command prints, and whether it did what was asked (the exit code follows it).
export interface MapResult {
  out: string;
  ok: boolean;
}

const good = (out: string): MapResult => ({ out, ok: true });
const bad = (out: string): MapResult => ({ out, ok: false });

const OPTIONS = {
  node: { type: 'string' },
  commit: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
} as const;

const readArgs = (argv: string[]) =>
  parseArgs({ args: argv, allowPositionals: true, options: OPTIONS });

// STORY: an agent of any harness makes, saves or reads the map of a plan.
export function runMap(argv: string[], cwd: string): MapResult {
  let args: ReturnType<typeof readArgs>;
  try {
    args = readArgs(argv);
  } catch (err) {
    return bad(`${err instanceof Error ? err.message : String(err)}\n\n${MAP_HELP}`);
  }
  const { values, positionals } = args;
  const [verb, planArg, fileArg] = positionals;
  // 1. Which command, and which plan.
  if (values.help || !verb || verb === 'help') return good(MAP_HELP);
  if (!['make', 'save', 'read'].includes(verb))
    return bad(`Unknown map command "${verb}".\n\n${MAP_HELP}`);
  if (!planArg) return bad(`Say which plan: elaia map ${verb} <plan file>`);
  const plan = findPlan(cwd, planArg);
  if (typeof plan === 'string') return bad(plan);
  // 2. The brief, a checked save, or a read.
  if (verb === 'make') return make(plan, planArg, values.commit);
  if (verb === 'save') return save(plan, cwd, fileArg);
  return read(plan, values.node);
}

function make(plan: Plan, saveAs: string, ref: string | undefined): MapResult {
  const commit = resolveCommit(plan.root, ref ?? 'HEAD');
  if (!commit) {
    return bad(
      !ref || ref === 'HEAD'
        ? 'The repo has no commit yet. Commit once, then make the map.'
        : `${ref} is not a commit in this repo.`,
    );
  }
  return good(brief({ plan: plan.rel, fingerprint: fingerprint(plan.text), commit, saveAs }));
}

function save(plan: Plan, cwd: string, fileArg: string | undefined): MapResult {
  if (!fileArg) return bad('Say which map file: elaia map save <plan> <file>');
  const file = path.resolve(cwd, fileArg);
  if (!existsSync(file)) return bad(`No map file at ${file}.`);
  let draft: unknown;
  try {
    draft = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    return bad(`${fileArg} is not JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  const result = checkMap(draft, {
    planText: plan.text,
    planPath: plan.rel,
    repo: repoLook(plan.root),
  });
  const notes = result.warnings.map((w) => `Note: ${w}`);
  if (!result.map) {
    const numbered = result.problems.map((p, i) => `${i + 1}. ${p}`);
    return bad(
      ['The map was not saved. Fix these, then save again:', ...numbered, ...notes].join('\n'),
    );
  }
  const stored = saveMap(commonDir(plan.root), result.map);
  return good([`Saved: ${stored}`, ...openQuestions(result.map), ...notes].join('\n'));
}

// What the map maker could not explain: the person sees it before they sign off.
function openQuestions(map: PlanMap): string[] {
  if (map.unclear.length === 0) return [];
  return [
    'Open questions for the person who signs off:',
    ...map.unclear.map((u) => `- ${u.where ? `${u.where}: ` : ''}${u.question}`),
  ];
}

function read(plan: Plan, node: string | undefined): MapResult {
  const map = loadMap(commonDir(plan.root), fingerprint(plan.text));
  if (!map)
    return bad(`No map for this version of ${plan.rel} yet. Make one: elaia map make ${plan.rel}`);
  if (!node) return good(JSON.stringify(map, null, 2));
  const found = map.nodes.find((n) => n.id === node);
  if (!found)
    return bad(`No node "${node}" in this map. Nodes: ${map.nodes.map((n) => n.id).join(', ')}`);
  const tasks = map.tasks
    .filter((t) => t.parts.some((p) => p.node === node))
    .map((t) => ({ n: t.n, title: t.title }));
  const help = Object.hasOwn(map.help, node) ? (map.help[node] ?? null) : null;
  return good(JSON.stringify({ node: found, tasks, help }, null, 2));
}

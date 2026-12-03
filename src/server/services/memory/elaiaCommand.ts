import path from 'node:path';
import { parseArgs } from 'node:util';
import { existsSync, readFileSync } from 'node:fs';
import { createStore, type Store } from '@/server/store/saved';
import { MAIN_CHAT, type ChatLine } from '@/shared';
import {
  askRule,
  askSetting,
  settingsList,
} from '@/server/services/asks/guardrails/tools/askCommand';
import { type MemoryProject, createSearch, memoryDocs, readChat } from './search';
import { notInDocs } from '@/server/services/memory/guardrails/tools/showOnlyDocs';
import { page } from '@/server/services/memory/guardrails/input/pageSize';
import { runMap } from '@/planmap/mapCommand';
import { pluginGuide } from './pluginGuide';

const HELP = `elaia — what Elaia remembers, and this project's settings and rules.

  elaia recall <words>          search this project
  elaia recall <words> --all    search every project in Elaia
  elaia show <ref>              read one result (a file, or thread:<chat name>)
  elaia settings                list this project's settings
  elaia setting <name> <value>  ask the person to change one: they decide on a card
  elaia rule <text>             ask the person to add a rule every agent here follows
  elaia map <make|save|read> …  a plan map: run "elaia map" for its own help
  elaia plugin-guide            how to build an Elaia plugin for a workflow tool

Options: --limit N (recall, default 5) · --from N (show: start at line or message N)
         --project PATH (instead of the folder you are in)`;

// The docs folder of the project's workflow tool, as Elaia saved it when the tool was found.
const memoryProject = (store: Store, p: string): MemoryProject => {
  const docs = store.projects.get(p)?.docsDir;
  return { path: p, docsDir: docs ? path.join(p, docs) : null };
};

// The project this folder belongs to; a ticket's worktree sits inside its project.
function projectOf(known: string[], folder: string): string | null {
  const inside = known.filter((p) => folder === p || folder.startsWith(`${p}${path.sep}`));
  return inside.sort((a, b) => b.length - a.length)[0] ?? null;
}

function main(argv: string[]): string {
  // A plan map needs no Elaia store: any harness may run it. A map that did not work exits 1.
  if (argv[0] === 'map') {
    const result = runMap(argv.slice(1), process.cwd());
    if (!result.ok) process.exitCode = 1;
    return result.out;
  }
  if (argv[0] === 'plugin-guide') return pluginGuide(__dirname);
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      project: { type: 'string' },
      all: { type: 'boolean', default: false },
      limit: { type: 'string', default: '5' },
      from: { type: 'string', default: '0' },
    },
  });
  const [command, ...words] = positionals;
  if (!command || command === 'help') return HELP;
  const root = process.env.ELAIA_STORE;
  if (!root) return 'Elaia did not say where its store is. Run this from an Elaia chat.';
  const store = createStore(root);
  const known = store.projects.list().map((p) => p.path);
  const asked = values.project ? path.resolve(values.project) : null;
  if (asked && !known.includes(asked)) return `${asked} is not a project in Elaia.`;
  const here = asked ?? projectOf(known, process.cwd());
  if (command === 'recall') {
    const query = words.join(' ').trim();
    if (!query) return 'Say what to look for: elaia recall <words>';
    const scope = values.all || !here ? known : [here];
    const limit = Number(values.limit) || 5;
    return recall({
      store,
      projects: scope.map((p) => memoryProject(store, p)),
      here: values.all ? null : here,
      query,
      limit,
    });
  }
  if (command === 'show') {
    if (!words[0]) return 'Say what to read: elaia show <ref> (refs come from elaia recall).';
    if (!here) return 'This folder is not an Elaia project. Add --project PATH.';
    return show(store, memoryProject(store, here), words[0], Number(values.from) || 0);
  }
  if (command === 'settings') return settingsList(store, here);
  // The chat that asked gets the card. Elaia names it in each chat's env.
  if (command === 'setting') {
    return askSetting(store, here, words, process.env.ELAIA_THREAD || MAIN_CHAT);
  }
  if (command === 'rule') return askRule(store, here, words, process.env.ELAIA_THREAD || MAIN_CHAT);
  return `Unknown command "${command}".\n\n${HELP}`;
}

export interface RecallOptions {
  store: Store;
  projects: MemoryProject[];
  // The project the agent works in, or null to say which project each hit is from.
  here: string | null;
  query: string;
  limit: number;
}

const refOf = (project: string, file: string) =>
  file.startsWith('thread:') ? file : path.relative(project, file);

// Search every doc and chat of the given projects; print the best hits and how to read each.
export function recall(opts: RecallOptions): string {
  const search = createSearch();
  search.rebuild(opts.projects.flatMap((p) => memoryDocs(opts.store, p)));
  const hits = search.query(opts.query).slice(0, opts.limit);
  if (hits.length === 0) return `Nothing found for "${opts.query}".`;
  const where = opts.here ? ` in ${path.basename(opts.here)}` : ' in every project';
  const count = hits.length === 1 ? '1 result' : `${hits.length} results`;
  const lines = [`${count} for "${opts.query}"${where}:`, ''];
  hits.forEach((hit, i) => {
    const ref = refOf(hit.project, hit.path);
    const from = opts.here === hit.project ? '' : ` --project ${JSON.stringify(hit.project)}`;
    lines.push(`${i + 1}. ${hit.title}${opts.here ? '' : ` (${path.basename(hit.project)})`}`);
    lines.push(`   ${hit.snippet}`);
    lines.push(`   read: elaia show ${JSON.stringify(ref)}${from}`, '');
  });
  return lines.join('\n');
}

const speaker = (e: ChatLine) =>
  e.kind === 'you' ? 'You' : e.source === 'tool' ? 'Elaia' : 'Agent';

// One chat (`thread:<name>`) or one file, from line or message `from`.
export function show(store: Store, project: MemoryProject, ref: string, from: number): string {
  const more = (next: number) => `elaia show ${JSON.stringify(ref)} --from ${next}`;
  if (ref.startsWith('thread:')) {
    const entries = readChat(store, project, ref.slice('thread:'.length)).filter((e) => e.shown);
    if (entries.length === 0) return `No chat called ${ref} in ${project.path}.`;
    const items = entries.map((e) => `[${speaker(e)} ${e.at.slice(0, 16)}] ${e.text.trim()}`);
    return page(items, from, more);
  }
  const file = path.resolve(project.path, ref);
  if (!existsSync(file)) return `No file ${ref} in ${project.path}.`;
  const refused = notInDocs(project, file);
  if (refused) return refused;
  return page(readFileSync(file, 'utf8').split('\n'), from, more);
}

try {
  process.stdout.write(`${main(process.argv.slice(2))}\n`);
} catch (err) {
  process.stderr.write(`elaia: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
}

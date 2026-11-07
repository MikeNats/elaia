import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Elaia names no workflow tool and none of their own step words: not in its code, its tests, its
// docs or its build. Plugins live with their tools.
const WORDS =
  /glafka|\bigor|\b(vima|epistle|lysis|genesis|ergon|poreia|krisis|epalitheusis|aporia|heureka|odysse|prosopon)\b/i;
// The same step words inside a name, like startGenesis.
const IN_NAMES = /[a-z](Genesis|Vima|Epistle|Lysis|Ergon|Poreia|Krisis|Aporia|Heureka|Odysse)/;
const ROOT = path.resolve(__dirname, '../../..');
const PLACES = ['src', 'test', 'scripts', 'README.md', 'CHANGELOG.md', 'package.json', 'run'];
const THIS_FILE = path.relative(ROOT, __filename);
// The README line that says which tool is the default (his choice, 2026-11-03).
const README_DEFAULT =
  '[glafka](https://github.com/MikeNats/glafka). The chats run on your own Claude Code, or on GitHub Copilot (`elaia.chatAgent`).';
// The other place a tool is named (his choice, 2026-10-18): the default value of the
// elaia.defaultWorkflow setting, its plugin and install lines.
const DEFAULT_LINE = /^\s*"(plugin|install)": "/;
function inDefaultWorkflow(rel: string, lines: string[], i: number): boolean {
  if (rel !== 'package.json' || !DEFAULT_LINE.test(lines[i] ?? '')) return false;
  const start = lines.findIndex((l) => l.includes('"elaia.defaultWorkflow"'));
  return start >= 0 && i > start && i <= start + 6;
}

function files(at: string): string[] {
  const full = path.join(ROOT, at);
  if (!existsSync(full)) return [];
  if (!statSync(full).isDirectory()) return [at];
  return readdirSync(full).flatMap((name) => files(path.join(at, name)));
}

describe('Elaia names no workflow tool', () => {
  it('has no tool name or tool step word in its code, tests, docs or build', () => {
    const hits = PLACES.flatMap(files)
      .filter((rel) => rel !== THIS_FILE)
      .flatMap((rel) =>
        readFileSync(path.join(ROOT, rel), 'utf8')
          .split('\n')
          .flatMap((line, i, lines) =>
            (WORDS.test(line) || IN_NAMES.test(line)) &&
            !inDefaultWorkflow(rel, lines, i) &&
            !(rel === 'README.md' && line === README_DEFAULT)
              ? [`${rel}:${i + 1}  ${line.trim()}`]
              : [],
          ),
      );
    expect(hits).toEqual([]);
  });
});

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The core names no workflow tool and none of their own step words. Only a tool's plugin may.
const WORDS =
  /glafka|\bigor|\b(vima|epistle|lysis|genesis|ergon|poreia|krisis|epalitheusis|aporia|heureka|odysse|prosopon)\b/i;
// The same step words inside a name, like startGenesis.
const IN_NAMES = /[a-z](Genesis|Vima|Epistle|Lysis|Ergon|Poreia|Krisis|Aporia|Heureka|Odysse)/;
const SRC = path.resolve(__dirname, '../../../src');
// The glafka plugin still lives here until it moves to plugins/glafka/.
const PLUGIN = [/^glafka\//, /^workflow\/glafka/, /^workflow\/index\.ts$/];
// The tool path setting goes when the plugin list replaces it.
const LATER = ['app/types.ts:17  glafkaPath: z.string().min(1),'];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : [full];
  });
}

describe('the core names no workflow tool', () => {
  it('has no tool name or tool step word in src/', () => {
    const hits = files(SRC)
      .map((file) => path.relative(SRC, file))
      .filter((rel) => !PLUGIN.some((p) => p.test(rel)))
      .flatMap((rel) =>
        readFileSync(path.join(SRC, rel), 'utf8')
          .split('\n')
          .flatMap((line, i) =>
            WORDS.test(line) || IN_NAMES.test(line) ? [`${rel}:${i + 1}  ${line.trim()}`] : [],
          ),
      );
    expect(hits.filter((hit) => !LATER.includes(hit))).toEqual([]);
  });
});

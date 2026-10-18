import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import type { TestProject } from 'vitest/node';

// Once per test run: the built-in plugins as the programs Elaia runs.
export default async function setup(project: TestProject) {
  const dir = mkdtempSync(path.join(tmpdir(), 'elaia-test-plugins-'));
  await build({
    entryPoints: { glafka: 'src/glafka/main.ts' },
    outdir: dir,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outExtension: { '.js': '.cjs' },
    logLevel: 'error',
  });
  project.provide('pluginDir', dir);
}

declare module 'vitest' {
  export interface ProvidedContext {
    pluginDir: string;
  }
}

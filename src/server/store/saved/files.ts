import path from 'node:path';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import type { z } from 'zod';

// A missing or corrupt file reads as the fallback. Everything here can be rebuilt or lost safely.
export function readJson<T>(file: string, schema: z.ZodType<T>, fallback: T): T {
  if (!existsSync(file)) return fallback;
  try {
    const parsed = schema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
    return parsed.success ? parsed.data : fallback;
  } catch {
    return fallback;
  }
}

// Write to a temp file, then rename, so a crash never leaves half a file.
export function writeJson(file: string, data: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`);
  renameSync(temp, file);
}

export function appendLines(file: string, lines: string[]): void {
  if (lines.length === 0) return;
  mkdirSync(path.dirname(file), { recursive: true });
  appendFileSync(file, lines.map((l) => `${l}\n`).join(''));
}

// Lines that fail the schema are skipped, so one bad line never loses a thread.
export function readLines<T>(file: string, schema: z.ZodType<T>): T[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .flatMap((line) => {
      try {
        const parsed = schema.safeParse(JSON.parse(line));
        return parsed.success ? [parsed.data] : [];
      } catch {
        return [];
      }
    });
}

// One entry of a JSON file kept by key goes. A file without it, or a broken one, is not written.
export function dropKey<T>(file: string, schema: z.ZodType<Record<string, T>>, key: string): void {
  const all = readJson<Record<string, T>>(file, schema, {});
  if (!(key in all)) return;
  delete all[key];
  writeJson(file, all);
}

// A folder name for a project: readable, and unique even when two repos share a name.
export function projectKey(projectPath: string): string {
  const hash = createHash('sha1').update(projectPath).digest('hex').slice(0, 8);
  return `${safeName(path.basename(projectPath))}-${hash}`;
}

// Ticket ids are already safe slugs; this guards against anything else.
export function safeName(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]/g, '_') || '_';
}

import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// The folder Elaia puts first on every agent's PATH, so `elaia recall` works in any chat.
export const binDir = (storeRoot: string) => path.join(storeRoot, 'bin');

export const MEMORY_TOOLS = ['Bash(elaia recall:*)', 'Bash(elaia show:*)'];
// Only the main chat and epic chats may pass your words to other chats. Ticket chats are
// blocked from every spelling of it (a path, env in front).
export const TELL_TOOL = 'Bash(elaia tell:*)';
export const TELL_BLOCK = 'Bash(*elaia* tell*)';

// What every agent gets: the `elaia` command, its store, and which chat it answers in. The tell
// token is set only for main and epic chat turns; empty, so none comes in from VS Code's own env.
export function memoryEnv(
  storeRoot: string,
  chat?: { project: string; thread: string },
  tellToken = '',
): Record<string, string> {
  const rest = process.env.PATH ?? '';
  return {
    PATH: `${binDir(storeRoot)}${path.delimiter}${rest}`,
    ELAIA_STORE: storeRoot,
    ELAIA_TELL_TOKEN: tellToken,
    ...(chat ? { ELAIA_PROJECT: chat.project, ELAIA_THREAD: chat.thread } : {}),
  };
}

const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

// Writes the `elaia` command. It uses `node` when there is one, else VS Code's own runtime.
export function installCli(storeRoot: string, cliFile: string, runtime: string): string {
  if (!existsSync(cliFile)) throw new Error(`${cliFile} is missing from the install`);
  const dir = binDir(storeRoot);
  mkdirSync(dir, { recursive: true });
  const args = `${quote(cliFile)} "$@"`;
  const sh = [
    '#!/bin/sh',
    '# Written by Elaia on every start. Search what Elaia remembers: elaia help',
    `export ELAIA_STORE=${quote(storeRoot)}`,
    `if command -v node >/dev/null 2>&1; then exec node ${args}; fi`,
    `ELECTRON_RUN_AS_NODE=1 exec ${quote(runtime)} ${args}`,
    '',
  ].join('\n');
  const file = path.join(dir, 'elaia');
  writeFileSync(file, sh);
  chmodSync(file, 0o755);
  const cmd = `@echo off\r\nset "ELAIA_STORE=${storeRoot}"\r\nnode "${cliFile}" %*\r\n`;
  writeFileSync(path.join(dir, 'elaia.cmd'), cmd);
  return file;
}

import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import type { ChatRef } from '@/shared';
import { appendLines } from '../jsonFiles';
import { projectKey, safeName } from '../folderNames';

// Raw agent output. A tool may delete its run logs at close, so we keep our own copy.
export function runsStore(root: string) {
  const dir = (ref: ChatRef) =>
    path.join(root, 'raw', projectKey(ref.project), safeName(ref.thread));
  // The file every line of this chat's turns goes to.
  const chatLog = (ref: ChatRef) => path.join(dir(ref), 'chat.log');
  return {
    dir,
    chatLog,
    // A closed ticket's run copies and chat log, all of them.
    remove(ref: ChatRef): void {
      rmSync(dir(ref), { recursive: true, force: true });
    },
    // Every line a chat turn printed, unfiltered.
    appendChat(ref: ChatRef, lines: string[]): void {
      appendLines(chatLog(ref), lines);
    },
    // The keys of the runs copied for this chat so far.
    keys(ref: ChatRef): string[] {
      const folder = dir(ref);
      if (!existsSync(folder)) return [];
      return readdirSync(folder)
        .filter((f) => f.endsWith('.log') && f !== 'chat.log')
        .map((f) => f.slice(0, -'.log'.length));
    },
    // Copies a finished run once, by its key. Returns false when it was already copied.
    // Only a plain file: for a symlink or anything else, the copy is a short note instead.
    copy(ref: ChatRef, key: string, source: string): boolean {
      const target = path.join(dir(ref), `${safeName(key)}.log`);
      if (existsSync(target)) return false;
      const plain = lstatSync(source).isFile();
      mkdirSync(path.dirname(target), { recursive: true });
      if (plain) copyFileSync(source, target);
      else writeFileSync(target, `Elaia did not copy ${source}: it is not a plain file.\n`);
      return true;
    },
  };
}

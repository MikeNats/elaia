import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ChatRef } from '@/shared';
import { projectKey, safeName } from '../folderNames';

// Each chat's live lines for its next message. A hook prints this file when the message goes in.
// Inspect has its own file, so a chat turn and an Inspect turn never overwrite each other.
export function liveStore(root: string) {
  const named = (ref: ChatRef, suffix: string) =>
    path.join(root, 'live', projectKey(ref.project), `${safeName(ref.thread)}${suffix}.txt`);
  const file = (ref: ChatRef) => named(ref, '');
  const inspectFile = (ref: ChatRef) => named(ref, '.inspect');
  // Empty text removes the file: the hook then prints nothing.
  const put = (at: string, text: string): string => {
    if (!text) {
      rmSync(at, { force: true });
      return at;
    }
    mkdirSync(path.dirname(at), { recursive: true });
    writeFileSync(at, text);
    return at;
  };
  return {
    file,
    inspectFile,
    write: (ref: ChatRef, text: string) => put(file(ref), text),
    writeInspect: (ref: ChatRef, text: string) => put(inspectFile(ref), text),
    remove(ref: ChatRef): void {
      rmSync(file(ref), { force: true });
      rmSync(inspectFile(ref), { force: true });
    },
  };
}

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ChatRef } from '@/shared';
import { projectKey, safeName } from '../folderNames';

// Each chat's live lines for its next message. A hook prints this file when the message goes in.
export function liveStore(root: string) {
  const file = (ref: ChatRef) =>
    path.join(root, 'live', projectKey(ref.project), `${safeName(ref.thread)}.txt`);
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
    write: (ref: ChatRef, text: string) => put(file(ref), text),
    remove(ref: ChatRef): void {
      rmSync(file(ref), { force: true });
    },
  };
}

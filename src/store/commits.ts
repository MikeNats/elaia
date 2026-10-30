import path from 'node:path';
import { z } from 'zod';
import { COMMIT_CHOICES, threadKey, type CommitChoice, type ThreadRef } from '@/shared';
import { dropKey, readJson, writeJson } from './files';

const FileSchema = z.record(z.string(), z.enum(COMMIT_CHOICES));

// Commit or No commit, for each chat. A chat with none may commit.
export function commitsStore(root: string) {
  const file = path.join(root, 'commits.json');
  const all = () => readJson(file, FileSchema, {});
  return {
    all,
    remove: (ref: ThreadRef) => dropKey(file, FileSchema, threadKey(ref)),
    get: (ref: ThreadRef): CommitChoice | null => all()[threadKey(ref)] ?? null,
    set: (ref: ThreadRef, choice: CommitChoice) =>
      writeJson(file, { ...all(), [threadKey(ref)]: choice }),
  };
}

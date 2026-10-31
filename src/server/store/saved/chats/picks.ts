import path from 'node:path';
import { z } from 'zod';
import { COMMIT_CHOICES, chatKey, type CommitChoice, type ChatRef } from '@/shared';
import { dropKey, readJson, writeJson } from '../jsonFiles';

// Your picks in a chat's bar: its model, its effort, and Commit or No commit.

const NameSchema = z.record(z.string(), z.string());

// The model you picked for each chat. A chat with none uses the agent's default.
export function modelsStore(root: string) {
  const file = path.join(root, 'models.json');
  const all = () => readJson(file, NameSchema, {});
  return {
    all,
    remove: (ref: ChatRef) => dropKey(file, NameSchema, chatKey(ref)),
    get: (ref: ChatRef): string | null => all()[chatKey(ref)] ?? null,
    set: (ref: ChatRef, model: string) => writeJson(file, { ...all(), [chatKey(ref)]: model }),
  };
}

// The effort you picked for each chat. A chat with none uses the agent's default.
export function effortsStore(root: string) {
  const file = path.join(root, 'efforts.json');
  const all = () => readJson(file, NameSchema, {});
  return {
    all,
    remove: (ref: ChatRef) => dropKey(file, NameSchema, chatKey(ref)),
    get: (ref: ChatRef): string | null => all()[chatKey(ref)] ?? null,
    set: (ref: ChatRef, effort: string) => writeJson(file, { ...all(), [chatKey(ref)]: effort }),
  };
}

const CommitSchema = z.record(z.string(), z.enum(COMMIT_CHOICES));

// Commit or No commit, for each chat. A chat with none may commit.
export function commitsStore(root: string) {
  const file = path.join(root, 'commits.json');
  const all = () => readJson(file, CommitSchema, {});
  return {
    all,
    remove: (ref: ChatRef) => dropKey(file, CommitSchema, chatKey(ref)),
    get: (ref: ChatRef): CommitChoice | null => all()[chatKey(ref)] ?? null,
    set: (ref: ChatRef, choice: CommitChoice) =>
      writeJson(file, { ...all(), [chatKey(ref)]: choice }),
  };
}

import path from 'node:path';
import { z } from 'zod';
import { threadKey, type ThreadRef } from '@/shared';
import { readJson, writeJson } from './files';

const PublishedSchema = z.array(z.string());

// Threads already written into their repo. Written once, never again.
export function publishedStore(root: string) {
  const file = path.join(root, 'published.json');
  const list = () => readJson(file, PublishedSchema, []);
  return {
    has: (ref: ThreadRef) => list().includes(threadKey(ref)),
    mark: (ref: ThreadRef) => writeJson(file, [...new Set([...list(), threadKey(ref)])]),
  };
}

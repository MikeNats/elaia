import path from 'node:path';
import { z } from 'zod';
import { chatKey, type ChatRef } from '@/shared';
import { readJson, writeJson } from '../jsonFiles';

const PublishedSchema = z.array(z.string());

// Threads already written into their repo. Written once, never again.
export function publishedStore(root: string) {
  const file = path.join(root, 'published.json');
  const list = () => readJson(file, PublishedSchema, []);
  return {
    has: (ref: ChatRef) => list().includes(chatKey(ref)),
    mark: (ref: ChatRef) => writeJson(file, [...new Set([...list(), chatKey(ref)])]),
  };
}

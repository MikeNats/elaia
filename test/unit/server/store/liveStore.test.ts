import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ChatRef } from '@/shared';
import { createStore } from '@/server/store/saved';

const A: ChatRef = { project: '/repo/shop', thread: '2026-10-13-add-csv-export' };
const B: ChatRef = { project: '/repo/shop', thread: '2026-10-14-total-with-vat' };

describe('live store', () => {
  it('each chat has its own live file (H2)', () => {
    const store = createStore(mkdtempSync(path.join(tmpdir(), 'live-store-')));
    store.live.write(A, 'text of A');
    store.live.write(B, 'text of B');
    expect(store.live.file(A)).not.toBe(store.live.file(B));
    expect(readFileSync(store.live.file(A), 'utf8')).toBe('text of A');
  });
  it('Inspect has its own file for the same chat', () => {
    const store = createStore(mkdtempSync(path.join(tmpdir(), 'live-store-')));
    store.live.write(A, 'chat lines');
    store.live.writeInspect(A, 'inspect lines');
    expect(store.live.inspectFile(A)).not.toBe(store.live.file(A));
    expect(readFileSync(store.live.file(A), 'utf8')).toBe('chat lines');
    expect(readFileSync(store.live.inspectFile(A), 'utf8')).toBe('inspect lines');
  });
  it('remove deletes both files', () => {
    const store = createStore(mkdtempSync(path.join(tmpdir(), 'live-store-')));
    store.live.write(A, 'x');
    store.live.writeInspect(A, 'y');
    store.live.remove(A);
    expect(existsSync(store.live.file(A))).toBe(false);
    expect(existsSync(store.live.inspectFile(A))).toBe(false);
  });
  it('writes the text, and empty text removes the file', () => {
    const store = createStore(mkdtempSync(path.join(tmpdir(), 'live-store-')));
    const at = store.live.write(A, 'Elaia, live: x');
    expect(at).toBe(store.live.file(A));
    expect(readFileSync(at, 'utf8')).toBe('Elaia, live: x');
    store.live.write(A, '');
    expect(existsSync(at)).toBe(false);
  });
});

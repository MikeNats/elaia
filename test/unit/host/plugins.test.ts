import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { builtInPlugins } from '@/host/plugins';

describe('builtInPlugins', () => {
  it('runs every dist/plugins/<id>.cjs with VS Code’s own runtime', () => {
    const ext = mkdtempSync(path.join(tmpdir(), 'elaia-ext-'));
    mkdirSync(path.join(ext, 'dist', 'plugins'), { recursive: true });
    writeFileSync(path.join(ext, 'dist', 'plugins', 'b.cjs'), '');
    writeFileSync(path.join(ext, 'dist', 'plugins', 'a.cjs'), '');
    writeFileSync(path.join(ext, 'dist', 'plugins', 'notes.txt'), '');
    expect(builtInPlugins(ext)).toEqual(
      ['a', 'b'].map((id) => ({
        id,
        command: process.execPath,
        args: [path.join(ext, 'dist', 'plugins', `${id}.cjs`)],
        env: { ELECTRON_RUN_AS_NODE: '1' },
      })),
    );
  });

  it('finds none when the folder is missing', () => {
    expect(builtInPlugins(mkdtempSync(path.join(tmpdir(), 'elaia-ext-')))).toEqual([]);
  });
});

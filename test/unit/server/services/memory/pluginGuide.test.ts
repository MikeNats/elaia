import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { pluginGuide } from '@/server/services/memory/pluginGuide';

describe('elaia plugin-guide', () => {
  it('prints the guide that ships next to the command', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'elaia-guide-'));
    mkdirSync(path.join(root, 'dist'));
    mkdirSync(path.join(root, 'docs'));
    writeFileSync(path.join(root, 'docs', 'build-a-plugin.md'), '# Build a plugin for Elaia\n');
    expect(pluginGuide(path.join(root, 'dist'))).toBe('# Build a plugin for Elaia\n');
  });

  it('no guide there: says where it is online', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'elaia-guide-'));
    expect(pluginGuide(dir)).toContain(
      'https://github.com/MikeNats/elaia/blob/main/docs/build-a-plugin.md',
    );
  });

  it('the real guide ships in the extension', async () => {
    const { readFileSync } = await import('node:fs');
    const ignore = readFileSync('.vscodeignore', 'utf8').split('\n');
    expect(ignore).toContain('!docs/build-a-plugin.md');
    expect(pluginGuide(path.resolve('dist'))).toContain('# Build a plugin for Elaia');
  });
});

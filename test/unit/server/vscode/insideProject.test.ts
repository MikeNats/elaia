import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { insideProject } from '@/server/vscode/insideProject';

describe('insideProject', () => {
  it('gives a file inside the project, and nothing outside it', () => {
    const project = mkdtempSync(path.join(tmpdir(), 'elaia-inside-'));
    mkdirSync(path.join(project, 'docs'));
    writeFileSync(path.join(project, 'docs', 'plan.md'), '# Plan');
    expect(insideProject(project, 'docs/plan.md')).toMatch(/docs\/plan\.md$/);
    expect(insideProject(project, '../x')).toBeNull();
    expect(insideProject(project, '/etc/hosts')).toBeNull();
    expect(insideProject(project, 'docs/missing.md')).toBeNull();
  });
});

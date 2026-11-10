import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { projectFile } from '@/server/routes/fromClient';

vi.mock('vscode', () => ({}));

describe('projectFile', () => {
  it('gives a file inside the project, and nothing outside it', () => {
    const project = mkdtempSync(path.join(tmpdir(), 'elaia-inside-'));
    mkdirSync(path.join(project, 'docs'));
    writeFileSync(path.join(project, 'docs', 'plan.md'), '# Plan');
    expect(projectFile(project, 'docs/plan.md')).toMatch(/docs\/plan\.md$/);
    expect(projectFile(project, '../x')).toBeNull();
    expect(projectFile(project, '/etc/hosts')).toBeNull();
    expect(projectFile(project, 'docs/missing.md')).toBeNull();
  });
});

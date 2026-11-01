import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { recall } from '@/server/services/memory/recall';
import { show } from '@/server/services/memory/show';
import { insideProject } from '@/server/services/memory/search';
import { createStore } from '@/server/store/saved';

const REFUSED = 'elaia show reads only files under docs/faketool/ or docs/elaia/.';

// A repo with a secret and a README at its root, and no docs yet.
function repo(): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-docs-')));
  writeFileSync(path.join(root, '.env'), 'SECRET=hunter2\n');
  writeFileSync(path.join(root, 'README.md'), '# Readme\n\nzanzibarquux lives here.\n');
  return root;
}

const memoryProject = (root: string) => ({
  path: root,
  docsDir: path.join(root, 'docs', 'faketool'),
});
const store = () => createStore(mkdtempSync(path.join(tmpdir(), 'elaia-docs-store-')));
const read = (root: string, ref: string) => show(store(), memoryProject(root), ref, 0);

describe('docs folders', () => {
  it('refuses docs/faketool when it links back to the project', () => {
    const root = repo();
    mkdirSync(path.join(root, 'docs'));
    symlinkSync('..', path.join(root, 'docs', 'faketool'));
    const out = read(root, 'docs/faketool/.env');
    expect(out).toBe(REFUSED);
    expect(out).not.toContain('hunter2');
  });

  it('refuses a docs folder reached through a linked parent', () => {
    const root = repo();
    mkdirSync(path.join(root, 'notes', 'faketool'), { recursive: true });
    writeFileSync(path.join(root, 'notes', 'faketool', 'x.md'), '# x\n');
    symlinkSync('notes', path.join(root, 'docs'));
    expect(read(root, 'docs/faketool/x.md')).toBe(REFUSED);
  });

  it('refuses docs/elaia when it is a link', () => {
    const root = repo();
    mkdirSync(path.join(root, 'real-elaia'));
    writeFileSync(path.join(root, 'real-elaia', 'x.md'), '# x\n');
    mkdirSync(path.join(root, 'docs'));
    symlinkSync('../real-elaia', path.join(root, 'docs', 'elaia'));
    expect(read(root, 'docs/elaia/x.md')).toBe(REFUSED);
  });

  // A guard, not a new rule: the project folder itself may be a link (/tmp on macOS).
  it('reads a real docs file when the project is reached through a link', () => {
    const root = repo();
    const spec = path.join(root, 'docs', 'faketool', 'tickets', 't1', 'spec.md');
    mkdirSync(path.dirname(spec), { recursive: true });
    writeFileSync(spec, '# Add CSV export\n');
    const linked = path.join(realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-link-'))), 'repo');
    symlinkSync(root, linked);
    expect(read(linked, 'docs/faketool/tickets/t1/spec.md')).toContain('# Add CSV export');
  });

  it('recall finds nothing through a docs link back to the project', () => {
    const root = repo();
    mkdirSync(path.join(root, 'docs'));
    symlinkSync('..', path.join(root, 'docs', 'faketool'));
    const out = recall({
      store: store(),
      projects: [memoryProject(root)],
      here: root,
      query: 'zanzibarquux',
      limit: 5,
    });
    expect(out).toBe('Nothing found for "zanzibarquux".');
  });

  it('insideProject: a real folder counts; the project root and a missing folder do not', () => {
    const root = repo();
    mkdirSync(path.join(root, 'docs', 'faketool'), { recursive: true });
    expect(insideProject(root, path.join(root, 'docs', 'faketool'))).toBe(true);
    expect(insideProject(root, root)).toBe(false);
    expect(insideProject(root, path.join(root, 'docs', 'elaia'))).toBe(false);
  });
});

describe('an old saved chat', () => {
  it('elaia show and elaia recall still read it: its card as words, its marks hidden', () => {
    const root = repo();
    const saved = store();
    const ref = { project: root, thread: '2026-10-13-add-csv-export' };
    const at = '2026-10-20T10:00:00Z';
    saved.threads.append(ref, [
      { at, kind: 'agent', text: 'The plan is ready.', shown: true, source: 'chat' },
      {
        at,
        kind: 'approval',
        text: 'Plan ready: zanzibarcard',
        shown: true,
        source: 'chat',
        card: 'plan:1',
        actions: [{ kind: 'merge', label: 'Merge it', value: 'T' }],
      },
      { at, kind: 'answered', text: '123#abc', shown: false, source: 'chat' },
      { at, kind: 'dropped', text: '456#def', shown: false, source: 'chat' },
      { at, kind: 'needs-you', text: 'Needs you: x', shown: true, source: 'tool' },
    ]);
    const shown = show(saved, memoryProject(root), `thread:${ref.thread}`, 0);
    expect(shown).toContain('The plan is ready.');
    expect(shown).toContain('Plan ready: zanzibarcard');
    expect(shown).toContain('Needs you: x');
    expect(shown).not.toContain('123#abc');
    const found = recall({
      store: saved,
      projects: [memoryProject(root)],
      here: root,
      query: 'zanzibarcard',
      limit: 5,
    });
    expect(found).toContain(`thread:${ref.thread}`);
  });
});

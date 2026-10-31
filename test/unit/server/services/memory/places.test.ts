import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { epicFile } from '@/server/store/epics';
import {
  chatsDir,
  elaiaDir,
  handoffsDir,
  ignoreElaiaDocs,
  prepareElaiaDir,
} from '@/server/services/memory';

const IGNORE = '# Elaia keeps chats and handoff notes here, on this machine only.\n*\n';
let project: string;
let elsewhere: string;
const ignoreFile = () => path.join(elaiaDir(project), '.gitignore');

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-places-')));
  elsewhere = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-elsewhere-')));
});

describe('prepareElaiaDir', () => {
  it('makes .elaia, its .gitignore and the folder asked for', () => {
    prepareElaiaDir(project, handoffsDir(project, 'project'));
    expect(readFileSync(ignoreFile(), 'utf8')).toBe(IGNORE);
    expect(existsSync(handoffsDir(project, 'project'))).toBe(true);
  });

  it('never makes a deleted project folder again', () => {
    rmSync(project, { recursive: true, force: true });
    expect(() => prepareElaiaDir(project, chatsDir(project))).toThrow(
      `The project folder is missing: ${project}`,
    );
    expect(existsSync(project)).toBe(false);
  });

  it('replaces a .gitignore that does not ignore everything', () => {
    mkdirSync(elaiaDir(project));
    writeFileSync(ignoreFile(), '# just a comment\n');
    prepareElaiaDir(project, chatsDir(project));
    expect(readFileSync(ignoreFile(), 'utf8')).toBe(IGNORE);
  });

  it('writes nothing through a symlinked .elaia', () => {
    symlinkSync(elsewhere, elaiaDir(project));
    expect(() => prepareElaiaDir(project, chatsDir(project))).toThrow(
      `${elaiaDir(project)} is a symlink. Elaia writes nothing there.`,
    );
    expect(readdirSync(elsewhere)).toEqual([]);
  });

  it('writes nothing through a symlinked folder inside .elaia', () => {
    mkdirSync(elaiaDir(project));
    symlinkSync(elsewhere, chatsDir(project));
    expect(() => prepareElaiaDir(project, chatsDir(project))).toThrow(
      `${chatsDir(project)} is a symlink. Elaia writes nothing there.`,
    );
    expect(readdirSync(elsewhere)).toEqual([]);
  });

  it('writes nothing through a symlinked .gitignore', () => {
    mkdirSync(elaiaDir(project));
    const target = path.join(elsewhere, 'tracked.txt');
    writeFileSync(target, 'keep me\n');
    symlinkSync(target, ignoreFile());
    expect(() => prepareElaiaDir(project, chatsDir(project))).toThrow('is a symlink');
    expect(readFileSync(target, 'utf8')).toBe('keep me\n');
  });

  it('refuses a folder outside .elaia', () => {
    expect(() => prepareElaiaDir(project, path.join(project, 'docs'))).toThrow('is not in');
  });
});

describe('ignoreElaiaDocs', () => {
  const DOCS_IGNORE = '# Elaia keeps epics and dropped files here, on this machine only.\n*\n';
  const docsDir = () => path.join(project, 'docs', 'elaia');
  const docsIgnore = () => path.join(docsDir(), '.gitignore');

  it('git does not see an epic once the folder has its .gitignore', () => {
    execFileSync('git', ['init', '-q'], { cwd: project });
    mkdirSync(path.dirname(epicFile(project, 'checkout')), { recursive: true });
    writeFileSync(epicFile(project, 'checkout'), '{}\n');
    ignoreElaiaDocs(project);
    expect(readFileSync(docsIgnore(), 'utf8')).toBe(DOCS_IGNORE);
    const status = execFileSync('git', ['status', '--porcelain'], {
      cwd: project,
      encoding: 'utf8',
    });
    expect(status).toBe('');
  });

  it('makes no folder unless asked', () => {
    ignoreElaiaDocs(project);
    expect(existsSync(path.join(project, 'docs'))).toBe(false);
    ignoreElaiaDocs(project, true);
    expect(readFileSync(docsIgnore(), 'utf8')).toBe(DOCS_IGNORE);
  });

  it('replaces a .gitignore that does not ignore everything', () => {
    mkdirSync(docsDir(), { recursive: true });
    writeFileSync(docsIgnore(), '# just a comment\n');
    ignoreElaiaDocs(project);
    expect(readFileSync(docsIgnore(), 'utf8')).toBe(DOCS_IGNORE);
  });

  it('never makes a deleted project folder again', () => {
    rmSync(project, { recursive: true, force: true });
    ignoreElaiaDocs(project, true);
    expect(existsSync(project)).toBe(false);
  });

  it('writes nothing through a symlinked docs/elaia', () => {
    mkdirSync(path.join(project, 'docs'));
    symlinkSync(elsewhere, docsDir());
    ignoreElaiaDocs(project, true);
    expect(readdirSync(elsewhere)).toEqual([]);
  });

  it('writes nothing through a symlinked .gitignore', () => {
    mkdirSync(docsDir(), { recursive: true });
    const target = path.join(elsewhere, 'tracked.txt');
    writeFileSync(target, 'keep me\n');
    symlinkSync(target, docsIgnore());
    ignoreElaiaDocs(project, true);
    expect(readFileSync(target, 'utf8')).toBe('keep me\n');
  });
});

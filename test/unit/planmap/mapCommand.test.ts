import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { fingerprint } from '@/planmap/fingerprint';
import { commonDir, headCommit } from '@/planmap/git';
import { mapFile } from '@/planmap/store';
import { MAP_HELP, runMap } from '@/planmap/mapCommand';
import { git, makeRepo } from '../../support/gitRepo';
import { aMap, PLAN_TEXT, REPO_FILES } from '../../support/planMap';

let repo: string;

beforeEach(() => {
  repo = makeRepo();
  for (const file of REPO_FILES) {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), 'x\n');
  }
  mkdirSync(path.join(repo, 'docs'));
  writeFileSync(path.join(repo, 'docs/plan.md'), PLAN_TEXT);
  git(repo, 'add', '.');
  git(repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'plan');
});

const draft = (map: unknown) => {
  writeFileSync(path.join(repo, 'draft.json'), JSON.stringify(map));
  return 'draft.json';
};

describe('elaia map', () => {
  it('shows its help with no words, and refuses an unknown word', () => {
    expect(runMap([], repo)).toEqual({ out: MAP_HELP, ok: true });
    const unknown = runMap(['draw', 'docs/plan.md'], repo);
    expect(unknown.out).toContain('Unknown map command "draw"');
    expect(unknown.ok).toBe(false);
  });

  it('shows its help for --help and -h, and for an option it does not know', () => {
    expect(runMap(['--help'], repo)).toEqual({ out: MAP_HELP, ok: true });
    expect(runMap(['make', '-h'], repo)).toEqual({ out: MAP_HELP, ok: true });
    const odd = runMap(['make', 'docs/plan.md', '--colour'], repo);
    expect(odd.ok).toBe(false);
    expect(odd.out).toMatch(/^Unknown option '--colour'.*\n\nelaia map — /s);
    expect(odd.out.endsWith(MAP_HELP)).toBe(true);
    expect(runMap(['read', 'docs/plan.md', '--node'], repo).ok).toBe(false);
  });

  it('says not ok when the plan or the map file is missing from the words', () => {
    expect(runMap(['make'], repo)).toEqual({
      out: 'Say which plan: elaia map make <plan file>',
      ok: false,
    });
    expect(runMap(['save', 'docs/plan.md'], repo)).toEqual({
      out: 'Say which map file: elaia map save <plan> <file>',
      ok: false,
    });
  });

  it('says so when the plan file is not there', () => {
    const result = runMap(['make', 'docs/none.md'], repo);
    expect(result.out).toContain('No plan file at');
    expect(result.ok).toBe(false);
  });

  it('make: prints the brief with this plan, its fingerprint and the commit', () => {
    const { out, ok } = runMap(['make', 'docs/plan.md'], repo);
    expect(ok).toBe(true);
    expect(out).toContain(`"fingerprint": "${fingerprint(PLAN_TEXT)}"`);
    expect(out).toContain(`"commit": "${headCommit(repo)}"`);
    expect(out).toContain('elaia map save docs/plan.md <your file>');
  });

  it('make --commit: names the commit where the plan started, as a full id', () => {
    const first = git(repo, 'rev-parse', 'HEAD~1');
    const named = runMap(['make', 'docs/plan.md', '--commit', 'HEAD~1'], repo);
    expect(named.out).toContain(`"commit": "${first}"`);
    expect(named.ok).toBe(true);
    const short = runMap(['make', 'docs/plan.md', '--commit', first.slice(0, 8)], repo);
    expect(short.out).toContain(`"commit": "${first}"`);
  });

  it('make --commit: says so when the commit is not in this repo', () => {
    expect(runMap(['make', 'docs/plan.md', '--commit', 'nope'], repo)).toEqual({
      out: 'nope is not a commit in this repo.',
      ok: false,
    });
  });

  it('save: lists the problems and stores nothing when a check fails', () => {
    const { out, ok } = runMap(['save', 'docs/plan.md', draft({ version: 1 })], repo);
    expect(out).toMatch(/^The map was not saved\. Fix these, then save again:\n1\. /);
    expect(ok).toBe(false);
    expect(existsSync(mapFile(commonDir(repo), fingerprint(PLAN_TEXT)))).toBe(false);
  });

  it('save: says not ok for a missing map file and for a file that is not JSON', () => {
    const missing = runMap(['save', 'docs/plan.md', 'none.json'], repo);
    expect(missing.out).toContain('No map file at');
    expect(missing.ok).toBe(false);
    writeFileSync(path.join(repo, 'bad.json'), '{ not json');
    const bad = runMap(['save', 'docs/plan.md', 'bad.json'], repo);
    expect(bad.out).toContain('bad.json is not JSON: ');
    expect(bad.ok).toBe(false);
  });

  it('save then read: a good map is stored, and read gives it back', () => {
    const map = aMap(fingerprint(PLAN_TEXT), headCommit(repo));
    map.unclear = [{ where: 'pins', question: 'Which event says the pins changed?' }];
    const saved = runMap(['save', 'docs/plan.md', draft(map)], repo);
    expect(saved.ok).toBe(true);
    expect(saved.out).toContain(`Saved: ${mapFile(commonDir(repo), fingerprint(PLAN_TEXT))}`);
    expect(saved.out).toContain('Which event says the pins changed?');
    const read = runMap(['read', 'docs/plan.md'], repo);
    expect(read.ok).toBe(true);
    expect(JSON.parse(read.out).id).toBe('pin-count');
  });

  it('save: a map over a size limit is stored, with a Note line', () => {
    const map = aMap(fingerprint(PLAN_TEXT), headCommit(repo));
    map.help.toolbar!.steps = Array.from({ length: 9 }, () => ({ do: 'x', why: '', next: '' }));
    const saved = runMap(['save', 'docs/plan.md', draft(map)], repo);
    expect(saved.ok).toBe(true);
    expect(saved.out).toContain('Note: Help "toolbar" has 9 steps: at most 8.');
  });

  it('read --node: one node, its tasks and its help', () => {
    runMap(['save', 'docs/plan.md', draft(aMap(fingerprint(PLAN_TEXT), headCommit(repo)))], repo);
    const one = JSON.parse(runMap(['read', 'docs/plan.md', '--node', 'pins'], repo).out);
    expect(one.node.file).toBe('src/features/map/store/pins.ts');
    expect(one.tasks).toEqual([{ n: 2, title: 'The count follows your edits' }]);
    expect(one.help.calledBy).toBe('The toolbar');
  });

  it('read --node: says not ok for a node the map does not have, even an object word', () => {
    runMap(['save', 'docs/plan.md', draft(aMap(fingerprint(PLAN_TEXT), headCommit(repo)))], repo);
    for (const node of ['ghost', 'constructor']) {
      const result = runMap(['read', 'docs/plan.md', '--node', node], repo);
      expect(result.out).toContain(`No node "${node}" in this map. Nodes: toolbar, `);
      expect(result.ok).toBe(false);
    }
  });

  it('read: says how to make a map when this version of the plan has none', () => {
    const result = runMap(['read', 'docs/plan.md'], repo);
    expect(result.out).toContain(
      'No map for this version of docs/plan.md yet. Make one: elaia map make docs/plan.md',
    );
    expect(result.ok).toBe(false);
  });

  it('works from a sub folder, with a plan path from there', () => {
    const { out } = runMap(['make', '../docs/plan.md'], path.join(repo, 'src'));
    expect(out).toContain('"plan": "docs/plan.md"');
    expect(out).toContain('elaia map save ../docs/plan.md <your file>');
  });

  it('make: says so when the plan is not inside a git repo', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'elaia-plain-'));
    writeFileSync(path.join(dir, 'plan.md'), PLAN_TEXT);
    expect(runMap(['make', 'plan.md'], dir)).toEqual({
      out: 'plan.md is not inside a git repository. Plan maps are stored in its .git folder, so the plan must be in a repo.',
      ok: false,
    });
  });

  it('make: says so when the repo has no commit yet', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'elaia-empty-'));
    git(dir, 'init', '-q', '-b', 'main');
    writeFileSync(path.join(dir, 'plan.md'), PLAN_TEXT);
    const expected = {
      out: 'The repo has no commit yet. Commit once, then make the map.',
      ok: false,
    };
    expect(runMap(['make', 'plan.md'], dir)).toEqual(expected);
    expect(runMap(['make', 'plan.md', '--commit', 'HEAD'], dir)).toEqual(expected);
  });
});

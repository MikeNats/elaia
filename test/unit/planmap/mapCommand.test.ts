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
    expect(runMap([], repo)).toBe(MAP_HELP);
    expect(runMap(['draw', 'docs/plan.md'], repo)).toContain('Unknown map command "draw"');
  });

  it('says so when the plan file is not there', () => {
    expect(runMap(['make', 'docs/none.md'], repo)).toContain('No plan file at');
  });

  it('make: prints the brief with this plan, its fingerprint and the commit', () => {
    const out = runMap(['make', 'docs/plan.md'], repo);
    expect(out).toContain(`"fingerprint": "${fingerprint(PLAN_TEXT)}"`);
    expect(out).toContain(`"commit": "${headCommit(repo)}"`);
    expect(out).toContain('elaia map save docs/plan.md <your file>');
  });

  it('make --commit: names the commit where the plan started, as a full id', () => {
    const first = git(repo, 'rev-parse', 'HEAD~1');
    expect(runMap(['make', 'docs/plan.md', '--commit', 'HEAD~1'], repo)).toContain(
      `"commit": "${first}"`,
    );
    expect(runMap(['make', 'docs/plan.md', '--commit', first.slice(0, 8)], repo)).toContain(
      `"commit": "${first}"`,
    );
  });

  it('make --commit: says so when the commit is not in this repo', () => {
    expect(runMap(['make', 'docs/plan.md', '--commit', 'nope'], repo)).toBe(
      'nope is not a commit in this repo.',
    );
  });

  it('save: lists the problems and stores nothing when a check fails', () => {
    const out = runMap(['save', 'docs/plan.md', draft({ version: 1 })], repo);
    expect(out).toMatch(/^The map was not saved\. Fix these, then save again:\n1\. /);
    expect(existsSync(mapFile(commonDir(repo), fingerprint(PLAN_TEXT)))).toBe(false);
  });

  it('save then read: a good map is stored, and read gives it back', () => {
    const map = aMap(fingerprint(PLAN_TEXT), headCommit(repo));
    map.unclear = [{ where: 'pins', question: 'Which event says the pins changed?' }];
    const saved = runMap(['save', 'docs/plan.md', draft(map)], repo);
    expect(saved).toContain(`Saved: ${mapFile(commonDir(repo), fingerprint(PLAN_TEXT))}`);
    expect(saved).toContain('Which event says the pins changed?');
    const read = JSON.parse(runMap(['read', 'docs/plan.md'], repo));
    expect(read.id).toBe('pin-count');
  });

  it('read --node: one node, its tasks and its help', () => {
    runMap(['save', 'docs/plan.md', draft(aMap(fingerprint(PLAN_TEXT), headCommit(repo)))], repo);
    const one = JSON.parse(runMap(['read', 'docs/plan.md', '--node', 'pins'], repo));
    expect(one.node.file).toBe('src/features/map/store/pins.ts');
    expect(one.tasks).toEqual([{ n: 2, title: 'The count follows your edits' }]);
    expect(one.help.calledBy).toBe('The toolbar');
  });

  it('read: says how to make a map when this version of the plan has none', () => {
    expect(runMap(['read', 'docs/plan.md'], repo)).toContain(
      'No map for this version of docs/plan.md yet. Make one: elaia map make docs/plan.md',
    );
  });

  it('works from a sub folder, with a plan path from there', () => {
    const out = runMap(['make', '../docs/plan.md'], path.join(repo, 'src'));
    expect(out).toContain('"plan": "docs/plan.md"');
    expect(out).toContain('elaia map save ../docs/plan.md <your file>');
  });

  it('make: says so when the plan is not inside a git repo', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'elaia-plain-'));
    writeFileSync(path.join(dir, 'plan.md'), PLAN_TEXT);
    expect(runMap(['make', 'plan.md'], dir)).toBe(
      'plan.md is not inside a git repository. Plan maps are stored in its .git folder, so the plan must be in a repo.',
    );
  });

  it('make: says so when the repo has no commit yet', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'elaia-empty-'));
    git(dir, 'init', '-q', '-b', 'main');
    writeFileSync(path.join(dir, 'plan.md'), PLAN_TEXT);
    expect(runMap(['make', 'plan.md'], dir)).toBe(
      'The repo has no commit yet. Commit once, then make the map.',
    );
  });
});

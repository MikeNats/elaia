import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { checkMap } from '@/planmap/checks/checkMap';
import { fingerprint } from '@/planmap/fingerprint';
import { commonDir, headCommit, repoLook, repoRoot, resolveCommit } from '@/planmap/git';
import { git, makeRepo } from '../../../support/gitRepo';
import { aMap, PLAN_TEXT, REPO_FILES } from '../../../support/planMap';

let repo: string;
let commit: string;

beforeEach(() => {
  repo = makeRepo();
  for (const file of REPO_FILES) {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), 'x\n');
  }
  git(repo, 'add', '.');
  git(repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'files');
  commit = headCommit(repo);
});

const check = (draft: unknown, planText = PLAN_TEXT) =>
  checkMap(draft, { planText, planPath: 'docs/plan.md', repo: repoLook(repo) });
const good = () => aMap(fingerprint(PLAN_TEXT), commit);

describe('checkMap', () => {
  it('passes a good map, and gives it back', () => {
    const result = check(good());
    expect(result.problems).toEqual([]);
    expect(result.map?.id).toBe('pin-count');
  });

  it('saves a map that is over a size limit, with a warning', () => {
    const map = good();
    map.help.toolbar!.steps = Array.from({ length: 9 }, () => ({ do: 'x', why: '', next: '' }));
    const result = check(map);
    expect(result.problems).toEqual([]);
    expect(result.map).not.toBeNull();
    expect(result.warnings).toEqual(['Help "toolbar" has 9 steps: at most 8.']);
  });

  it('names the field when the shape is wrong, and gives no map', () => {
    const result = check({ ...good(), version: 2 });
    expect(result.map).toBeNull();
    expect(result.problems[0]).toMatch(/^version: /);
  });

  it('refuses a map made from another version of the plan', () => {
    const result = check(good(), `${PLAN_TEXT}\nOne more line.\n`);
    expect(result.problems.join('\n')).toContain('made from another version of the plan');
  });

  it('refuses a map for another plan file', () => {
    const map = good();
    map.madeFrom.plan = 'docs/other.md';
    expect(check(map).problems).toContain(
      'madeFrom.plan is "docs/other.md", but this plan is "docs/plan.md".',
    );
  });

  it('finds a plan task missing from the map, and a map task not in the plan', () => {
    const map = good();
    map.tasks[2]!.n = 9;
    const problems = check(map).problems;
    expect(problems).toContain(
      'Task 1 "Hidden pins do not count" is in the plan, but not in the map.',
    );
    expect(problems).toContain('Task 9 is in the map, but not in the plan.');
  });

  it('finds a planned file with no node, and a node file the plan never names', () => {
    const map = good();
    map.nodes[4]!.file = 'src/features/map/store/countAll.ts';
    const problems = check(map).problems;
    expect(problems).toContain(
      'The plan creates or changes src/features/map/store/countPins.ts, but no new or changed node has it.',
    );
    expect(problems).toContain(
      'src/features/map/store/countAll.ts is a new or changed node, but the plan does not create or change it.',
    );
  });

  it('takes a node file the plan names with others on one line, or in a short form', () => {
    const text = PLAN_TEXT.replace(
      '- Create: `src/features/pins/PinCount.tsx` (shows the number)',
      '- Create: `src/features/pins/PinCount.tsx`, `src/features/pins/usePinCount.ts`, `pins/Extra.ts`',
    );
    const map = aMap(fingerprint(text), commit);
    map.nodes.push({
      id: 'extra',
      file: 'src/features/pins/Extra.ts',
      area: 'pins',
      change: 'new',
      role: 'one more file',
    });
    map.tasks[0]!.parts.push({ name: 'Extra', what: 'one more file', node: 'extra' });
    map.help.extra = map.help.pinCount!;
    expect(check(map, text).problems).toEqual([]);
  });

  it('takes a test file as a node when the plan names it on a Test line', () => {
    const map = good();
    map.nodes.push({
      id: 'countTest',
      file: 'test/unit/map/countPins.test.ts',
      area: 'store',
      change: 'new',
      role: 'proves the count',
    });
    map.tasks[2]!.parts.push({ name: 'Test', what: 'proves it', node: 'countTest' });
    map.help.countTest = map.help.countPins!;
    expect(check(map).problems).toEqual([]);
  });

  it('takes a task that changes no file', () => {
    const map = good();
    map.tasks[2]!.parts = [];
    map.tasks[1]!.parts.push({ name: 'countPins', what: 'counts the pins', node: 'countPins' });
    expect(check(map).problems).toEqual([]);
  });

  it('still refuses a node file the plan never names, even with a short form around', () => {
    const map = good();
    map.nodes[4]!.file = 'src/features/map/store/countAll.ts';
    expect(check(map).problems).toContain(
      'src/features/map/store/countAll.ts is a new or changed node, but the plan does not create or change it.',
    );
  });

  it('warns, and does not fail, when the plan has no task headings or file lines', () => {
    const text = 'A plan with no headings.\n';
    const map = aMap(fingerprint(text), commit);
    const result = check(map, text);
    expect(result.problems).toEqual([]);
    expect(result.warnings).toHaveLength(2);
  });

  it('checks the files against the repo at the plan commit', () => {
    const map = good();
    map.nodes[0]!.file = 'src/nowhere/Toolbar.tsx';
    map.nodes[4]!.change = 'new';
    map.nodes[3]!.change = 'new';
    const problems = check(map).problems;
    expect(problems).toContain(
      "src/nowhere/Toolbar.tsx is marked changed, but it is not in the repo at the plan's commit.",
    );
    expect(problems).toContain(
      "src/features/map/store/pins.ts is marked new, but it is already in the repo at the plan's commit.",
    );
  });

  it('refuses a commit the repo does not have', () => {
    const map = aMap(fingerprint(PLAN_TEXT), 'b'.repeat(40));
    expect(check(map).problems).toContain(
      `madeFrom.commit ${'b'.repeat(40)} is not a commit in this repo.`,
    );
  });
});

describe('git', () => {
  it('finds the top folder and the shared .git folder, from a sub folder too', () => {
    const sub = path.join(repo, 'src');
    expect(repoRoot(sub)).toBe(repoRoot(repo));
    expect(commonDir(sub)).toBe(path.join(repoRoot(repo), '.git'));
  });
});

describe('resolveCommit', () => {
  it('gives the full commit id for HEAD, a branch, a short id and an older commit', () => {
    git(repo, 'branch', 'old');
    git(
      repo,
      '-c',
      'user.email=t@t',
      '-c',
      'user.name=t',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'x',
    );
    expect(resolveCommit(repo, 'HEAD')).toBe(headCommit(repo));
    expect(resolveCommit(repo, 'old')).toBe(commit);
    expect(resolveCommit(repo, 'HEAD~1')).toBe(commit);
    expect(resolveCommit(repo, commit.slice(0, 8))).toBe(commit);
  });

  it('gives null for a name git does not know, for a tree, and for an option', () => {
    expect(resolveCommit(repo, 'nope')).toBeNull();
    expect(resolveCommit(repo, 'HEAD~50')).toBeNull();
    expect(resolveCommit(repo, 'HEAD^{tree}')).toBeNull();
    expect(resolveCommit(repo, '--all')).toBeNull();
  });
});

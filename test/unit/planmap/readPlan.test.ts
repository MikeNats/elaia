import { describe, expect, it } from 'vitest';
import { fingerprint } from '@/planmap/fingerprint';
import { readPlan } from '@/planmap/readPlan';
import { PLAN_TEXT } from '../../support/planMap';

describe('readPlan', () => {
  it('reads each task heading with its number and title', () => {
    expect(readPlan(PLAN_TEXT).tasks).toEqual([
      { n: 1, title: 'Hidden pins do not count' },
      { n: 2, title: 'The count follows your edits' },
      { n: 3, title: 'The toolbar shows a pin count' },
    ]);
  });

  it('reads Create and Modify files, without line numbers, and leaves test files out', () => {
    expect(readPlan(PLAN_TEXT).files).toEqual([
      'src/features/map/store/countPins.ts',
      'src/features/pins/usePinCount.ts',
      'src/features/map/store/pins.ts',
      'src/features/map/toolbar/Toolbar.tsx',
      'src/features/pins/PinCount.tsx',
    ]);
  });

  it('takes ### Task headings too', () => {
    expect(readPlan('### Task 4: Small one\n').tasks).toEqual([{ n: 4, title: 'Small one' }]);
  });

  it('finds nothing in a plan with no headings and no file lines', () => {
    expect(readPlan('Just words.\n')).toEqual({ tasks: [], files: [], allowed: [] });
  });

  it('skips headings and file lines inside code blocks', () => {
    const text = '```\n## Task 9: Not real\n- Create: `src/x.ts`\n```\n## Task 1: Real\n';
    expect(readPlan(text)).toEqual({
      tasks: [{ n: 1, title: 'Real' }],
      files: [],
      allowed: [],
    });
  });

  it('leaves out spec files and __tests__ folders', () => {
    const text =
      '- Create: `src/a/__tests__/x.ts`\n- Create: `src/a/b.spec.tsx`\n- Modify: `src/a/c.ts`\n';
    expect(readPlan(text).files).toEqual(['src/a/c.ts']);
  });
});

describe('readPlan: one line, several files', () => {
  it('must-have files take the first file of a line; allowed takes every file named', () => {
    const text = '- Modify: `src/a.ts`, `src/b.ts`\n- Modify: `src/c.ts` (`funcName`)\n';
    const plan = readPlan(text);
    expect(plan.files).toEqual(['src/a.ts', 'src/c.ts']);
    expect(plan.allowed).toEqual(['src/a.ts', 'src/b.ts', 'src/c.ts', 'funcName']);
  });

  it('allowed has Test lines and test files too, without line numbers, once each', () => {
    const text =
      '- Create: `src/a.ts:12`, `test/a.test.ts:12-30`\n- Test: `test/a.test.ts`, `test/b.test.ts`\n';
    const plan = readPlan(text);
    expect(plan.files).toEqual(['src/a.ts']);
    expect(plan.allowed).toEqual(['src/a.ts', 'test/a.test.ts', 'test/b.test.ts']);
  });

  it('skips files inside code blocks, and lines that are not file lines', () => {
    const text = '```\n- Test: `src/x.ts`\n```\nSee `src/y.ts`.\n- Note: `src/z.ts`\n';
    expect(readPlan(text).allowed).toEqual([]);
  });
});

describe('fingerprint', () => {
  it('is 12 hex characters, and changes when one letter changes', () => {
    expect(fingerprint(PLAN_TEXT)).toMatch(/^[0-9a-f]{12}$/);
    expect(fingerprint(PLAN_TEXT)).toBe(fingerprint(PLAN_TEXT));
    expect(fingerprint(`${PLAN_TEXT}x`)).not.toBe(fingerprint(PLAN_TEXT));
  });
});

import { describe, expect, it } from 'vitest';
import { MAX, mapProblems, mapWarnings } from '@/planmap/checks/mapChecks';
import { aMap } from '../../../support/planMap';

describe('mapProblems', () => {
  it('finds nothing wrong in a good map', () => {
    expect(mapProblems(aMap())).toEqual([]);
  });

  it('finds an id used twice', () => {
    const map = aMap();
    map.nodes[1]!.id = 'toolbar';
    expect(mapProblems(map)).toContain('Node id "toolbar" is used twice.');
  });

  it('finds a node in an area the map does not have', () => {
    const map = aMap();
    map.nodes[0]!.area = 'nowhere';
    expect(mapProblems(map)).toContain(
      'Node "toolbar" has no area, or an area the map does not have.',
    );
  });

  it('wants an outside node with no area', () => {
    const map = aMap();
    map.nodes.push({
      id: 'agent',
      file: 'AI agent',
      area: 'ui',
      change: 'outside',
      role: 'calls in',
    });
    expect(mapProblems(map)).toContain(
      'Node "agent" is outside the app, so its area must be null.',
    );
  });

  it('finds a new or changed node that no task part points at', () => {
    const map = aMap();
    map.tasks[2]!.parts = [{ name: 'Other', what: 'x', node: 'pins' }];
    expect(mapProblems(map)).toContain(
      'Node "countPins" (src/features/map/store/countPins.ts) is new or changed, but no task part points at it.',
    );
  });

  it('finds a link or a part that points at no node', () => {
    const map = aMap();
    map.links.push({ from: 'toolbar', to: 'ghost', words: 'calls' });
    map.tasks[0]!.parts.push({ name: 'Ghost', what: 'x', node: 'ghost2' });
    const problems = mapProblems(map);
    expect(problems).toContain('Link "calls" points at node "ghost", which the map does not have.');
    expect(problems).toContain(
      'Task 3, part "Ghost" points at node "ghost2", which the map does not have.',
    );
  });

  it('finds a new or changed node with no help, and help for no node', () => {
    const map = aMap();
    delete map.help.countPins;
    map.help.ghost = map.help.pins!;
    const problems = mapProblems(map);
    expect(problems).toContain(
      'Node "countPins" (src/features/map/store/countPins.ts) is new or changed, but has no help.',
    );
    expect(problems).toContain('Help "ghost" is for a node the map does not have.');
  });

  it('finds a later task that calls into an earlier one', () => {
    const map = aMap();
    map.tasks.reverse(); // build order 1, 2, 3: the helper first
    expect(mapProblems(map)).toEqual([
      'Review order: in task 3, "pinCount" gets the number "usePinCount" in task 2, so task 3 must come before task 2.',
      'Review order: in task 2, "usePinCount" counts with "countPins" in task 1, so task 2 must come before task 1.',
    ]);
  });

  it('takes a node in two tasks, with a caller in each', () => {
    const map = aMap();
    // pins is held by task 2 and by task 3, and both tasks call it.
    map.tasks[0]!.parts.push({ name: 'Pins read', what: 'the toolbar reads it', node: 'pins' });
    map.links.push({ from: 'pinCount', to: 'pins', words: 'reads' });
    expect(mapProblems(map)).toEqual([]);
  });

  it('names the first task of the caller and the last task of what it calls', () => {
    const map = aMap();
    map.tasks[0]!.parts.push({ name: 'Pins read', what: 'x', node: 'pins' });
    map.links.push({ from: 'countPins', to: 'pins', words: 'reads' });
    expect(mapProblems(map)).toEqual([
      'Review order: in task 1, "countPins" reads "pins" in task 2, so task 1 must come before task 2.',
    ]);
  });

  it('does not call a big map a problem: size is for mapWarnings', () => {
    const map = aMap();
    map.help.toolbar!.steps = Array.from({ length: 9 }, () => ({ do: 'x', why: '', next: '' }));
    expect(mapProblems(map)).toEqual([]);
  });

  it('refuses a node that has no help, even when its id is an object word', () => {
    const map = aMap();
    map.nodes.push({
      id: 'constructor',
      file: 'src/features/pins/New.ts',
      area: 'pins',
      change: 'new',
      role: 'one more file',
    });
    map.tasks[0]!.parts.push({ name: 'New', what: 'x', node: 'constructor' });
    expect(mapProblems(map)).toContain(
      'Node "constructor" (src/features/pins/New.ts) is new or changed, but has no help.',
    );
  });
});

describe('mapWarnings', () => {
  it('has nothing to say about a small map', () => {
    expect(mapWarnings(aMap())).toEqual([]);
  });

  it('says a map is too big, a help has too many steps or checks, a line is too long', () => {
    const map = aMap();
    map.help.toolbar!.steps = Array.from({ length: MAX.steps + 1 }, () => ({
      do: 'x',
      why: '',
      next: '',
    }));
    map.help.toolbar!.check = Array.from({ length: MAX.checks + 1 }, () => 'x');
    map.tasks[0]!.why = 'w'.repeat(MAX.line + 1);
    const warnings = mapWarnings(map);
    expect(warnings).toContain('Help "toolbar" has 9 steps: at most 8.');
    expect(warnings).toContain('Help "toolbar" has 6 checks: at most 5.');
    expect(warnings).toContain(`"${'w'.repeat(40)}…" has 121 characters: at most 120.`);
  });

  it('says there are too many areas, nodes or tasks', () => {
    const map = aMap();
    const area = map.areas[0]!;
    const node = map.nodes[5]!;
    map.areas = Array.from({ length: MAX.areas + 1 }, (_, i) => ({ ...area, id: `area${i}` }));
    map.nodes = Array.from({ length: MAX.nodes + 1 }, (_, i) => ({ ...node, id: `node${i}` }));
    map.tasks = Array.from({ length: MAX.tasks + 1 }, (_, i) => ({ ...map.tasks[0]!, n: i + 1 }));
    expect(mapWarnings(map)).toEqual([
      '15 areas: at most 14. Group them, or split the ticket.',
      '41 nodes: at most 40. Group them, or split the ticket.',
      '13 tasks: at most 12. Group them, or split the ticket.',
    ]);
  });
});

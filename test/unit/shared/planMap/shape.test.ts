import { describe, expect, it } from 'vitest';
import { PlanMapSchema } from '@/shared/planMap/shape';
import { aMap } from '../../../support/planMap';

const parses = (map: unknown) => PlanMapSchema.safeParse(map).success;

describe('PlanMapSchema', () => {
  it('takes a whole map', () => {
    expect(parses(aMap())).toBe(true);
  });

  it('refuses an id that is not short camelCase', () => {
    const map = aMap();
    map.nodes[0]!.id = 'Tool Bar';
    expect(parses(map)).toBe(false);
  });

  it('refuses a fingerprint that is not 12 hex characters', () => {
    expect(parses(aMap('xyz'))).toBe(false);
  });

  it('refuses a commit that is not a full commit id', () => {
    expect(parses(aMap('0123456789ab', 'abc'))).toBe(false);
  });

  it('takes a task with no parts, for a task that changes no file', () => {
    const map = aMap();
    map.tasks[0]!.parts = [];
    expect(parses(map)).toBe(true);
  });

  it('refuses help with no steps or no checks', () => {
    const noSteps = aMap();
    noSteps.help.toolbar!.steps = [];
    const noChecks = aMap();
    noChecks.help.toolbar!.check = [];
    expect(parses(noSteps)).toBe(false);
    expect(parses(noChecks)).toBe(false);
  });

  it('refuses an empty line a person would read', () => {
    const map = aMap();
    map.tasks[0]!.title = '   ';
    expect(parses(map)).toBe(false);
  });
});

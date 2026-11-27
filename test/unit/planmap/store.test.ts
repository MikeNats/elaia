import { mkdtempSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadMap, mapFile, mapsDir, saveMap } from '@/planmap/store';
import { aMap } from '../../support/planMap';

let common: string;

beforeEach(() => {
  common = mkdtempSync(path.join(tmpdir(), 'elaia-planmap-'));
});

describe('the map store', () => {
  it('saves a map under its fingerprint, and loads it back', () => {
    const file = saveMap(common, aMap('aaaaaaaaaaaa'));
    expect(file).toBe(path.join(common, 'planmap', 'aaaaaaaaaaaa.json'));
    expect(loadMap(common, 'aaaaaaaaaaaa')?.title).toBe('Show how many pins are on the map');
  });

  it('keeps two plans apart, and leaves no temporary file behind', () => {
    saveMap(common, aMap('aaaaaaaaaaaa'));
    saveMap(common, aMap('bbbbbbbbbbbb'));
    expect(readdirSync(mapsDir(common)).sort()).toEqual(['aaaaaaaaaaaa.json', 'bbbbbbbbbbbb.json']);
  });

  it('gives null for a plan with no map, a broken file, or a file of the wrong shape', () => {
    expect(loadMap(common, 'cccccccccccc')).toBeNull();
    mkdirSync(mapsDir(common), { recursive: true });
    writeFileSync(mapFile(common, 'dddddddddddd'), '{ not json');
    writeFileSync(mapFile(common, 'eeeeeeeeeeee'), '{"version": 1}');
    expect(loadMap(common, 'dddddddddddd')).toBeNull();
    expect(loadMap(common, 'eeeeeeeeeeee')).toBeNull();
  });
});

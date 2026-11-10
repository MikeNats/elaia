import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findAgents } from '@/server/services/agents/start/findAgents';

// A folder with these programs in it, as a PATH.
function pathWith(...names: string[]): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'elaia-path-'));
  for (const name of names) {
    writeFileSync(path.join(dir, name), '#!/bin/sh\n');
    chmodSync(path.join(dir, name), 0o755);
  }
  return dir;
}

describe('the agents this machine has', () => {
  const s = { claudePath: 'claude' };

  it('finds each by its command on PATH', () => {
    expect(findAgents(s, pathWith('claude'))).toEqual(['claude']);
    expect(findAgents(s, pathWith('copilot'))).toEqual(['copilot']);
    expect(findAgents(s, pathWith('claude', 'copilot'))).toEqual(['claude', 'copilot']);
    expect(findAgents(s, pathWith())).toEqual([]);
  });

  it('uses the commands in your settings, a full path too', () => {
    const dir = pathWith('my-claude');
    expect(findAgents({ claudePath: path.join(dir, 'my-claude') }, '')).toEqual(['claude']);
    expect(
      findAgents({ claudePath: 'claude', copilotPath: 'gh-copilot' }, pathWith('gh-copilot')),
    ).toEqual(['copilot']);
  });

  it('a file that cannot run is not an agent', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'elaia-path-'));
    writeFileSync(path.join(dir, 'claude'), 'not a program');
    expect(findAgents(s, dir)).toEqual([]);
  });
});

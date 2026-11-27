import { afterEach, describe, expect, it } from 'vitest';
import { chatRulesFor, noCommitFor } from '@/server/features/chats/guardrails/tools/chatLimits';
import { NO_COMMIT } from '@/server/services/agents/guardrails/tools/noCommitRules';
import type { AppState } from '@/server/store/inMemory';
import { blockedBy } from '../../../../../../support/claudeRules';

const project = '/repo';
const T1 = '2026-10-13-add-csv-export';
// Where VS Code keeps Elaia's store on a Mac: a path with a space in it.
const ROOT = '/Users/me/Library/Application Support/Code/User/globalStorage/x.elaia';
// The commit choice of every chat in this file; a test sets it.
let commitChoice: string | null = null;

// Only what these read: the store's folder, and the chat's commit choice.
const state = {
  deps: { store: { root: ROOT, commits: { get: () => commitChoice } } },
} as unknown as AppState;

// The same in every chat and every turn.
const rules = () => chatRulesFor(state);

describe("Elaia's store", () => {
  it('no chat edits or reads a file there', () => {
    for (const tool of ['Edit', 'Write', 'NotebookEdit', 'Read'])
      expect(rules()).toContain(`${tool}(/${ROOT}/**)`);
  });

  it.each([
    `echo '[]' > "${ROOT}/plugins.json"`,
    `cd "${ROOT}" && rm plugins.json`,
    'echo x > "$ELAIA_STORE/projects.json"',
    "node -e \"require('fs').rmSync(process.env.ELAIA_STORE + '/locks')\"",
    // The same folder, with the home folder spelled another way.
    `echo '[]' > ~/Library/Application\\ Support/Code/User/globalStorage/x.elaia/plugins.json`,
    'cat "$HOME/Library/Application Support/Code/User/globalStorage/x.elaia/plugins.json"',
    'cd ~/Library/Application\\ Support/Code/User/globalStorage/x.elaia && rm plugins.json',
  ])('no chat runs %s', (command) => {
    expect(blockedBy(rules(), command)).toBe(true);
  });

  it('every chat still runs elaia recall and show', () => {
    expect(blockedBy(rules(), 'elaia recall csv export --all')).toBe(false);
    expect(blockedBy(rules(), 'elaia show "docs/faketool/x/spec.md"')).toBe(false);
  });

  it('every chat may make, save and read a plan map', () => {
    expect(blockedBy(rules(), 'elaia map make docs/tickets/t1/plan.md')).toBe(false);
    expect(blockedBy(rules(), 'elaia map save docs/tickets/t1/plan.md /tmp/m.json')).toBe(false);
    expect(blockedBy(rules(), 'elaia map read docs/tickets/t1/plan.md --node pins')).toBe(false);
  });
});

describe('No commit', () => {
  const commits = [
    'git commit -m "fix"',
    'git commit',
    'git -C /repo commit -am "x"',
    'git add . && git commit -m "x"',
    'git add .; git commit -m "x"',
  ];
  const ref = { project, thread: T1 };
  afterEach(() => {
    commitChoice = null;
  });

  // Claude gets a flag file and a hook instead (claudeSameTools): changed rules restart it.
  it('is not in the deny rules, which stay the same in every turn', () => {
    commitChoice = 'no-commit';
    for (const command of commits) expect(blockedBy(rules(), command)).toBe(false);
  });

  it('the rules other agents get stop every usual spelling, and not git status', () => {
    for (const command of commits) expect(blockedBy(NO_COMMIT, command)).toBe(true);
    expect(blockedBy(NO_COMMIT, 'git status')).toBe(false);
  });

  it('holds for the chat in every turn but Commit all now', () => {
    commitChoice = 'no-commit';
    expect(noCommitFor(state, ref, {})).toBe(true);
    expect(noCommitFor(state, ref, { commitNow: true })).toBe(false);
  });

  it('Commit, or no choice yet: the agent may commit', () => {
    for (const choice of ['commit', null]) {
      commitChoice = choice;
      expect(noCommitFor(state, ref, {})).toBe(false);
    }
  });
});

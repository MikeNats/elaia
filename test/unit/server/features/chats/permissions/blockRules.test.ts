import { afterEach, describe, expect, it } from 'vitest';
import { chatRulesFor } from '@/server/features/chats/permissions/blockRules';
import type { AppState } from '@/server/store/types';
import { MAIN_CHAT } from '@/shared';
import { blockedBy } from '../../../../../support/claudeRules';

const project = '/repo';
const T1 = '2026-10-13-add-csv-export';
const EPIC = 'epic-publish-polish';
// Where VS Code keeps Elaia's store on a Mac: a path with a space in it.
const ROOT = '/Users/me/Library/Application Support/Code/User/globalStorage/x.elaia';
// The commit choice of every chat in this file; a test sets it.
let commitChoice: string | null = null;

// Only what chatRulesFor reads: the store's folder, and the chat's commit choice.
const state = {
  deps: { store: { root: ROOT, commits: { get: () => commitChoice } } },
} as unknown as AppState;

const rulesIn = (thread: string, turn: { commitNow?: boolean; build?: boolean } = {}) =>
  chatRulesFor(state, { project, thread }, turn);

describe("Elaia's store", () => {
  const chats = [MAIN_CHAT, T1, EPIC];

  it('no chat edits or reads a file there', () => {
    for (const thread of chats)
      for (const tool of ['Edit', 'Write', 'NotebookEdit', 'Read'])
        expect(rulesIn(thread)).toContain(`${tool}(/${ROOT}/**)`);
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
    for (const thread of chats) expect(blockedBy(rulesIn(thread), command)).toBe(true);
  });

  it('every chat still runs elaia recall and show', () => {
    for (const thread of chats) {
      expect(blockedBy(rulesIn(thread), 'elaia recall csv export --all')).toBe(false);
      expect(blockedBy(rulesIn(thread), 'elaia show "docs/faketool/x/spec.md"')).toBe(false);
    }
  });
});

describe('No commit', () => {
  const NO_COMMIT = [
    'Bash(git commit:*)',
    'Bash(git commit)',
    'Bash(git -C * commit*)',
    'Bash(*&& git commit*)',
    'Bash(*; git commit*)',
  ];
  const commits = [
    'git commit -m "fix"',
    'git commit',
    'git -C /repo commit -am "x"',
    'git add . && git commit -m "x"',
    'git add .; git commit -m "x"',
  ];
  afterEach(() => {
    commitChoice = null;
  });

  it('adds a rule for every usual spelling of git commit, in every chat', () => {
    commitChoice = 'no-commit';
    for (const thread of [MAIN_CHAT, EPIC, T1]) {
      expect(rulesIn(thread)).toEqual(expect.arrayContaining(NO_COMMIT));
      for (const command of commits) expect(blockedBy(rulesIn(thread), command)).toBe(true);
    }
    expect(blockedBy(rulesIn(T1), 'git status')).toBe(false);
  });

  it('the Commit all now turn has none of them', () => {
    commitChoice = 'no-commit';
    const rules = rulesIn(T1, { commitNow: true });
    for (const rule of NO_COMMIT) expect(rules).not.toContain(rule);
    for (const command of commits) expect(blockedBy(rules, command)).toBe(false);
  });

  it('No commit holds for the chat in every turn but Commit all now', () => {
    commitChoice = 'no-commit';
    expect(blockedBy(rulesIn(T1), 'git commit -m "step 1"')).toBe(true);
    expect(blockedBy(rulesIn(T1, { commitNow: true }), 'git commit -m "step 1"')).toBe(false);
  });

  it('Commit, or no choice yet: the agent may commit', () => {
    for (const choice of ['commit', null]) {
      commitChoice = choice;
      for (const rule of NO_COMMIT) expect(rulesIn(T1)).not.toContain(rule);
    }
  });
});

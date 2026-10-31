import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { denyRulesFor } from '@/server/features/chats/permissions/blockRules';
import type { AppState } from '@/server/store/types';
import { handshake } from '@/server/services/tools/plugin';
import { MAIN_CHAT } from '@/shared';
import { blockedBy } from '../../../../../support/claudeRules';
import { fakePlugin } from '../../../../../support/fakePlugin';
import { makeTicket } from '../../../../../support/ticket';

const project = '/repo';
const T1 = '2026-10-13-add-csv-export';
// Starts with T1's id, so a rule for one ticket must not catch the other.
const T2 = '2026-10-13-add-csv-export-v2';
const EPIC = 'epic-publish-polish';
// Where VS Code keeps Elaia's store on a Mac: a path with a space in it.
const ROOT = '/Users/me/Library/Application Support/Code/User/globalStorage/x.elaia';
const { plugin } = fakePlugin();
// The commit choice of every chat in this file; a test sets it.
let commitChoice: string | null = null;

// Only what denyRulesFor reads: the fake tool's plugin, and the project's tickets.
// T1 is still being planned, so its chat also gets the planner's rules.
const state = {
  deps: {
    settings: () => ({ plugins: [] }),
    store: {
      root: ROOT,
      projects: { get: () => ({ tool: 'faketool', ask: false }) },
      plugins: { list: () => [plugin] },
      commits: { get: () => commitChoice },
    },
  },
  projects: new Map([
    [project, { tickets: [makeTicket({ id: T1, started: false }), makeTicket({ id: T2 })] }],
  ]),
} as unknown as AppState;

// The rules come from the plugin's handshake: done before the first chat.
beforeAll(() => handshake(plugin));

const rulesIn = (
  thread: string,
  turn: { push?: boolean; commitNow?: boolean; build?: boolean } = {},
) => denyRulesFor(state, { project, thread }, turn);

describe('a ticket chat keeps to its own ticket', () => {
  it.each([
    `faketool cancel ${T2}`,
    `faketool cancel --force ${T2}`,
    `faketool build --background ${T2}`,
    `faketool close --force ${T2}`,
    `faketool show ${T2}`,
    `FORCE=1 faketool cancel ${T2}`,
  ])('blocks %s', (command) => {
    expect(blockedBy(rulesIn(T1), command)).toBe(true);
  });

  it.each([
    `faketool next ${T1}`,
    `faketool spec ${T1} docs/faketool/${T1}/spec.md --title "x"`,
    `faketool note ${T1} --code "plan and create first"`,
    `faketool note ${T1} --code "install deps first"`,
    'faketool show --all',
  ])('lets %s run', (command) => {
    expect(blockedBy(rulesIn(T1), command)).toBe(false);
  });

  it('lets a ticket whose id starts with another id run its own steps', () => {
    expect(blockedBy(rulesIn(T2), `faketool next ${T2}`)).toBe(false);
    expect(blockedBy(rulesIn(T2), `faketool cancel --force ${T1}`)).toBe(true);
  });
});

describe('the planner rules hold in a ticket chat still planning', () => {
  it.each([`faketool plan ${T1} plan.md`, `STEP=1 faketool plan ${T1}`, 'faketool create "idea"'])(
    'blocks %s in a ticket chat still planning',
    (command) => {
      expect(blockedBy(rulesIn(T1), command)).toBe(true);
    },
  );

  it('leaves them out of a ticket chat whose work began', () => {
    expect(blockedBy(rulesIn(T2), `faketool plan ${T2} plan.md`)).toBe(false);
  });
});

describe('commands for every ticket stay in the main chat', () => {
  const shared = ['faketool sweep', 'faketool sweep --all', `faketool sweep ${T1}`];

  it.each(shared)('blocks %s in a ticket chat and an epic chat', (command) => {
    expect(blockedBy(rulesIn(T1), command)).toBe(true);
    expect(blockedBy(rulesIn(EPIC), command)).toBe(true);
  });

  it.each(shared)('lets the main chat run %s', (command) => {
    expect(blockedBy(rulesIn(MAIN_CHAT), command)).toBe(false);
  });
});

describe('every chat', () => {
  it('pushes only in the Push button turn', () => {
    for (const thread of [MAIN_CHAT, T1, EPIC]) {
      expect(blockedBy(rulesIn(thread), 'faketool push')).toBe(true);
      expect(blockedBy(rulesIn(thread, { push: true }), 'faketool push')).toBe(false);
    }
  });

  it('removes no worktree by hand', () => {
    for (const thread of [MAIN_CHAT, T1, EPIC]) {
      expect(blockedBy(rulesIn(thread), `git worktree remove .worktrees/${T1}`)).toBe(true);
    }
  });
});

describe("Elaia's store", () => {
  const chats = [MAIN_CHAT, T1, EPIC];

  it('no chat edits or reads a file there', () => {
    for (const thread of chats)
      for (const tool of ['Edit', 'Write', 'NotebookEdit', 'Read'])
        expect(rulesIn(thread)).toContain(`${tool}(/${ROOT}/**)`);
  });

  it.each([
    `echo '[]' > "${ROOT}/plugins.json"`,
    `cd "${ROOT}" && rm trusted.json`,
    'echo x > "$ELAIA_STORE/projects.json"',
    "node -e \"require('fs').rmSync(process.env.ELAIA_STORE + '/locks')\"",
    // The same folder, with the home folder spelled another way.
    `echo '[]' > ~/Library/Application\\ Support/Code/User/globalStorage/x.elaia/plugins.json`,
    'cat "$HOME/Library/Application Support/Code/User/globalStorage/x.elaia/trusted.json"',
    'cd ~/Library/Application\\ Support/Code/User/globalStorage/x.elaia && rm trusted.json',
  ])('no chat runs %s', (command) => {
    for (const thread of chats) expect(blockedBy(rulesIn(thread), command)).toBe(true);
  });

  it('every chat still runs elaia recall and show, and the planners elaia tell', () => {
    for (const thread of chats) {
      expect(blockedBy(rulesIn(thread), 'elaia recall csv export --all')).toBe(false);
      expect(blockedBy(rulesIn(thread), 'elaia show "docs/faketool/x/spec.md"')).toBe(false);
    }
    for (const thread of [MAIN_CHAT, EPIC])
      expect(blockedBy(rulesIn(thread), `elaia tell ${T2} "use the new names"`)).toBe(false);
  });
});

describe('telling other chats', () => {
  it('is blocked in a ticket chat, and open to the main chat and epic chats', () => {
    const tellCommand = `elaia tell ${T2} "use the new names"`;
    expect(blockedBy(rulesIn(T1), tellCommand)).toBe(true);
    expect(blockedBy(rulesIn(T1), `ELAIA_THREAD=project elaia tell ${T2} "x"`)).toBe(true);
    expect(blockedBy(rulesIn(T1), `"$ELAIA_STORE/bin/elaia" tell ${T2} "x"`)).toBe(true);
    expect(blockedBy(rulesIn('project'), tellCommand)).toBe(false);
    expect(blockedBy(rulesIn(EPIC), tellCommand)).toBe(false);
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
    expect(blockedBy(rulesIn(T2), 'git status')).toBe(false);
  });

  it('the Commit all now turn has none of them', () => {
    commitChoice = 'no-commit';
    const rules = rulesIn(T2, { commitNow: true });
    for (const rule of NO_COMMIT) expect(rules).not.toContain(rule);
    for (const command of commits) expect(blockedBy(rules, command)).toBe(false);
  });

  it('Commit, or no choice yet: the agent may commit', () => {
    for (const choice of ['commit', null]) {
      commitChoice = choice;
      for (const rule of NO_COMMIT) expect(rulesIn(T2)).not.toContain(rule);
    }
  });
});

describe('only the Build turn moves a ticket on', () => {
  afterEach(() => {
    commitChoice = null;
  });

  it('a started ticket chat may not run a build step on its own', () => {
    expect(blockedBy(rulesIn(T2), `faketool build ${T2}`)).toBe(true);
  });

  it('nor may the main chat or an epic chat', () => {
    for (const thread of [MAIN_CHAT, EPIC]) {
      expect(rulesIn(thread)).toContain('Bash(faketool build *)');
      expect(blockedBy(rulesIn(thread), `faketool build ${T2}`)).toBe(true);
    }
  });

  it('the Build turn may run its build step', () => {
    expect(blockedBy(rulesIn(T2, { build: true }), `faketool build ${T2}`)).toBe(false);
  });

  it('the Build turn commits, even in a chat set to No commit', () => {
    commitChoice = 'no-commit';
    expect(blockedBy(rulesIn(T2), 'git commit -m "step 1"')).toBe(true);
    expect(blockedBy(rulesIn(T2, { build: true }), 'git commit -m "step 1"')).toBe(false);
  });

  it('the Build turn still may not push', () => {
    expect(blockedBy(rulesIn(T2, { build: true }), `faketool push ${T2}`)).toBe(true);
  });
});

describe('only the Close and Cancel buttons end a ticket', () => {
  it.each([MAIN_CHAT, EPIC])('the %s chat may not close or cancel a ticket', (thread) => {
    expect(blockedBy(rulesIn(thread), `faketool close ${T2}`)).toBe(true);
    expect(blockedBy(rulesIn(thread), `faketool cancel ${T2}`)).toBe(true);
  });

  it.each([T1, T2])('the %s chat may not close or cancel its own ticket', (thread) => {
    expect(blockedBy(rulesIn(thread), `faketool close ${thread}`)).toBe(true);
    expect(blockedBy(rulesIn(thread), `faketool cancel ${thread}`)).toBe(true);
  });

  it('nor the Build turn or the Push turn', () => {
    expect(blockedBy(rulesIn(T2, { build: true }), `faketool close ${T2}`)).toBe(true);
    expect(blockedBy(rulesIn(T2, { push: true }), `faketool cancel ${T2}`)).toBe(true);
  });
});

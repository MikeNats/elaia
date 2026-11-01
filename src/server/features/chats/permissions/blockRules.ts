import path from 'node:path';
import { EDIT_TOOLS } from '@/server/services/agents';
import type { ChatRef } from '@/shared';
import type { AppState, ReplyRights } from '../../../store/types';

// No commit: every usual spelling of git commit. Only the Commit all now turn may commit.
const NO_COMMIT = [
  'Bash(git commit:*)',
  'Bash(git commit)',
  'Bash(git -C * commit*)',
  'Bash(*&& git commit*)',
  'Bash(*; git commit*)',
];
// The Build turn's coder commits each step: the tool's review reads the commits.
const noCommit = (app: AppState, ref: ChatRef, turn: ReplyRights) =>
  !turn.commitNow && !turn.build && app.deps.store.commits.get(ref) === 'no-commit';

// The store's last two path parts (globalStorage/<publisher>.<name>): they have no space, so a
// command finds them however it spells the home folder (~, $HOME, `Application\ Support`).
const storeTail = (root: string) => `${path.basename(path.dirname(root))}/${path.basename(root)}`;

// Elaia's store says which plugin commands run: no chat reads or writes there (Claude applies Read rules to Grep and Glob too), nor names it in a command. `elaia`
// itself is on PATH by its plain name, so it still works.
const storeRules = (root: string) => [
  ...[...EDIT_TOOLS, 'Read'].map((tool) => `${tool}(/${root}/**)`),
  `Bash(*${root}*)`,
  `Bash(*${storeTail(root)}*)`,
  'Bash(*ELAIA_STORE*)',
];

// What a chat is held to: Elaia's own store, and No commit when you picked it. You tell the chat
// what to do, as in a terminal (his call, 2026-10-30).
export function chatRulesFor(app: AppState, ref: ChatRef, turn: ReplyRights): string[] {
  return [...storeRules(app.deps.store.root), ...(noCommit(app, ref, turn) ? NO_COMMIT : [])];
}

import path from 'node:path';
import { EDIT_TOOLS } from '@/server/services/agents/claude/guardrails/tools/readOnlyHook';
import type { ChatRef } from '@/shared';
import type { ReplyRights, Uses } from '@/server/store/inMemory';

// No commit, picked for the chat. Only the Commit all now turn may commit.
export const noCommitFor = (app: Uses<'deps'>, ref: ChatRef, turn: ReplyRights) =>
  !turn.commitNow && app.deps.store.commits.get(ref) === 'no-commit';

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

// What a chat is held to in every turn: Elaia's own store. You tell the chat what to do, as in a
// terminal (his call, 2026-10-30). No commit changes from turn to turn, so it is apart.
export function chatRulesFor(app: Uses<'deps'>): string[] {
  return storeRules(app.deps.store.root);
}

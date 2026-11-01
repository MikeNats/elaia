import { headsOf, spellings } from '@/server/services/tools/calls';
import type { AgentChoice } from '@/server/services/agents/run';
import type { ChatRef } from '@/shared';
import { agentFor } from '../reply/whichAgent';
import { forEpicHandOff } from '../../epics/fromMainChat';
import type { AppState, ReplyRights } from '../../../store/types';

// Each head (git, /usr/bin/git, env git, xargs -n1 git) with each rest, as `X` and `X *`:
// a rule with two `*` misses the bare command, and a bare `git push` still pushes.
const risky = (program: string, rests: string[]) =>
  rests.flatMap((rest) => [
    ...spellings(headsOf(program), rest),
    ...(rest.endsWith('*') ? [] : spellings(headsOf(program), rest === '' ? '*' : `${rest} *`)),
  ]);

// Always blocked: they reach outside the repo, or cannot be undone. Claude matches rules as text,
// so these stop the usual spellings, not every one.
// git push is not here: you tell the chat when to push (his call, 2026-10-30).
export const RISKY = [
  // Every recursive delete: an agent has no terminal, so `rm -r` asks nothing, like `rm -rf`.
  ...risky('rm', ['-r*', '-R*', '-fr*', '-fR*', '* -r*', '* -R*', '*--recursive*']),
  ...risky('sudo', ['']),
  ...risky('curl', ['']),
  ...risky('wget', ['']),
  ...risky('npm', ['publish']),
];

// The agent runs commands without asking; deny rules still hold in bypassPermissions (checked). A
// refused command is the agent saying so. No sandbox: a command written another way can still run.
function withPermissions(agent: AgentChoice): AgentChoice {
  // While a coder works the chat only reads. Bypass would still let Bash write (`cat > file`), and
  // so would accepted edits: in default mode a command outside your allow list is refused.
  if (agent.readOnly) return { ...agent, permissionMode: 'default' };
  const denyRules = [...(agent.denyRules ?? []), ...RISKY];
  return { ...agent, permissionMode: 'bypassPermissions', denyRules };
}

// The agent for one turn: who runs it, an epic hand-off's limits, its permissions, and the model
// and effort you picked for the chat.
export async function replyAgent(app: AppState, ref: ChatRef, typed: string, turn: ReplyRights) {
  const agent = withPermissions(forEpicHandOff(ref, typed, await agentFor(app, ref, turn)));
  const model = app.deps.store.models.get(ref);
  const effort = app.deps.store.efforts.get(ref);
  return { ...agent, ...(model ? { model } : {}), ...(effort ? { effort } : {}) };
}

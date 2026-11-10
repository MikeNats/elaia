import type { AgentChoice } from '@/server/services/agents/chatAgent';
import { headsOf, spellings } from '@/server/services/workflow/guardrails/tools/commandSpellings';

// Each head (git, /usr/bin/git, env git, xargs -n1 git) with each rest, as `X` and `X *`:
// a rule with two `*` misses the bare command, and a bare `git push` still pushes.
const risky = (program: string, rests: string[]) =>
  rests.flatMap((rest) => [
    ...spellings(headsOf(program), rest),
    ...(rest.endsWith('*') ? [] : spellings(headsOf(program), rest === '' ? '*' : `${rest} *`)),
  ]);

// Always blocked: they reach outside the repo, or cannot be undone. Matched as text, so they stop
// the usual spellings only. git push is not here: you tell the chat when to push.
export const RISKY = [
  // Every recursive delete: an agent has no terminal, so `rm -r` asks nothing, like `rm -rf`.
  ...risky('rm', ['-r*', '-R*', '-fr*', '-fR*', '* -r*', '* -R*', '*--recursive*']),
  ...risky('sudo', ['']),
  ...risky('curl', ['']),
  ...risky('wget', ['']),
  ...risky('npm', ['publish']),
];

// Commands run without asking; deny rules still hold in bypassPermissions (checked). A free chat
// has none and no lock, as in Claude Code (your call, 2026-11-08); lockFor.ts keeps a coder's files.
export function withPermissions(agent: AgentChoice, free: boolean): AgentChoice {
  const denyRules = free ? [] : [...(agent.denyRules ?? []), ...RISKY];
  return { ...agent, permissionMode: 'bypassPermissions', denyRules };
}

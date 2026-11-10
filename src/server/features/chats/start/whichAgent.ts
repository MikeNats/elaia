import type { ChatButtons } from '@/shared';
import type { Uses } from '@/server/store/inMemory';
import type { AgentName } from '@/server/services/agents/start/findAgents';
import type { Choice } from '@/server/services/agents/acp/start/copilotChoices';
import { CLAUDE_EFFORTS, CLAUDE_MODELS } from '@/server/services/agents/claude/start/models';

// A host that does not say what it has: Claude, as before.
const foundAgents = (app: Uses<'deps'>): AgentName[] => app.deps.agents?.() ?? ['claude'];

// Who answers the chats: your setting, else the one agent this machine has. Two: you pick
// ("ask"). None: nothing can answer ("none").
export function whichAgent(app: Uses<'deps' | 'loggedOut'>): AgentName | 'ask' | 'none' {
  const set = app.deps.settings().chatAgent;
  if (set) return set;
  const found = foundAgents(app);
  // One that is not logged in steps aside for one that is.
  const ready = found.filter((a) => !app.loggedOut.has(a));
  const pool = ready.length > 0 ? ready : found;
  if (pool.length === 1) return pool[0]!;
  return pool.length > 1 ? 'ask' : 'none';
}

// STORY: ask each agent found whether it is logged in: at start, and on Check again.
export async function checkLogins(app: Uses<'deps' | 'loggedOut'>): Promise<void> {
  const ask = app.deps.loggedIn;
  if (!ask) return;
  const found = foundAgents(app);
  const answers = await Promise.all(found.map((a) => ask(a)));
  app.loggedOut = new Set(found.filter((_, i) => !answers[i]));
}

// Who must log in before a chat can answer: your pick, or each agent found when none is.
export function needsLogin(app: Uses<'deps' | 'loggedOut'>): AgentName[] {
  const who = whichAgent(app);
  if (who === 'none') return [];
  const team = who === 'ask' ? foundAgents(app) : [who];
  return team.every((a) => app.loggedOut.has(a)) ? team : [];
}

const NAMES: Record<AgentName, string> = { claude: 'Claude', copilot: 'Copilot' };
const LOG_IN: Record<AgentName, string> = { claude: 'claude auth login', copilot: 'copilot login' };

// Found but not logged in: how to log in, and a button to look again once you did.
export function loginCard(agents: AgentName[]): ChatButtons {
  return {
    says: agents.map(
      (a) =>
        `${NAMES[a]} was found, but it is not logged in. To log in, run this in a terminal: \`${LOG_IN[a]}\`, then press Check again.`,
    ),
    buttons: [{ kind: 'check-login', label: 'Check again', value: '' }],
    links: [],
  };
}

// The name the chat shows for who answers. None until one is picked.
export function agentName(app: Uses<'deps' | 'loggedOut'>): string | undefined {
  const who = whichAgent(app);
  return who === 'ask' || who === 'none' ? undefined : NAMES[who];
}

// The models and efforts a chat can pick on that agent. Copilot's come from Copilot itself.
export function choicesOf(app: Uses<'deps' | 'loggedOut'>): {
  models: Choice[];
  efforts: Choice[];
} {
  const who = whichAgent(app);
  if (who === 'claude') return { models: CLAUDE_MODELS, efforts: CLAUDE_EFFORTS };
  if (who === 'copilot') return app.deps.copilotChoices?.() ?? { models: [], efforts: [] };
  return { models: [], efforts: [] };
}

// Said instead of an answer while nobody can answer.
export const NOT_PICKED = {
  login: 'Log in first: the right column says how.',
  ask: 'Pick who answers your chats first, in the right column: Claude or Copilot.',
  none: 'No agent was found on this machine. Install Claude Code (`claude`) or GitHub Copilot CLI (`copilot`), then reload the window.',
} as const;

// Both are on this machine and you never picked: the main chat asks, with one button each.
export const PICK_BUTTONS = {
  says: ['Who answers your chats? You can change it later in Settings: elaia.chatAgent.'],
  buttons: [
    { kind: 'pick-agent' as const, label: 'Claude', value: 'claude' },
    { kind: 'pick-agent' as const, label: 'Copilot', value: 'copilot' },
  ],
  links: [],
};

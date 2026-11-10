import { canLock } from '@/server/services/agents/guardrails/tools/lock';

// Agents, but free chats, start only inside the lock that keeps your settings: none here, so none start.
const NO_LOCK =
  'This system has no sandbox Elaia can lock agents in, so no agent starts: without one, an agent could change your settings. Elaia needs macOS, or Linux with bubblewrap (bwrap). On Windows, open the project in WSL.';

// Why this chat's agent may not start on this system, or null. A free chat needs no lock.
export const noLockWhy = (free: boolean): string | null => (!free && !canLock() ? NO_LOCK : null);

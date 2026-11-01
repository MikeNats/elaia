import type { Ticket } from '../ticket';
import type { ChatTokens, TokenRow } from '../tokens';
import type { ProviderLimits } from '../limits';
import type { LiveAgent } from '../liveAgent';

// An epic and how far each of its tickets is, for the tree.
export interface EpicView {
  slug: string;
  title: string;
  status: string;
  tickets: {
    key: string;
    title: string;
    ticketId: string | null;
    state: string;
    // The keys of the tickets this one waits for.
    dependsOn?: string[];
  }[];
}

export interface ProjectState {
  path: string;
  name: string;
  tickets: Ticket[];
  // Token use of the tool's own runs, one row per ticket.
  tokens: TokenRow[];
  // Token use of Elaia's chat turns, by thread name.
  chatTokens: Record<string, ChatTokens>;
  epics: EpicView[];
  error: string | null;
  // The workflow tool's own steps, with plain labels. Empty: it gives none.
  stages?: { id: string; label: string }[];
}

// A dot in the tree: a question waits for your answer, or there is something new.
export type Attention = 'waiting' | 'new';

// May a chat's agent commit? No commit: only the Commit all now turn may.
export const COMMIT_CHOICES = ['commit', 'no-commit'] as const;
export type CommitChoice = (typeof COMMIT_CHOICES)[number];

export interface ScreenState {
  projects: ProjectState[];
  // What each ticket's coder said lately, oldest first, by thread key.
  coderLines?: Record<string, string[]>;
  // By thread key. Threads with nothing to say are left out.
  attention?: Record<string, Attention>;
  // How chats treat commands outside your allow list.
  permissions?: 'ask' | 'auto';
  // The models a chat can pick (from the agent in use), and the one picked per thread key.
  models?: { id: string; label: string }[];
  chosenModels?: Record<string, string>;
  // The same for efforts. Empty: the agent has none.
  efforts?: { id: string; label: string }[];
  chosenEfforts?: Record<string, string>;
  // The commit choice per thread key. None: Commit.
  chosenCommits?: Record<string, CommitChoice>;
  // Claude's slash commands by project, and the real model name by thread key ("Opus 5.5").
  slashCommands?: Record<string, string[]>;
  modelNames?: Record<string, string>;
  // Your plan's limits, as each provider last reported them; what Elaia itself spent in the
  // last 5 hours and 7 days (dollars at API prices); whether an ask for new numbers is running
  // now (timer or button); and whether the last ask you made with the button failed.
  usage?: {
    limits: ProviderLimits[];
    spent: { session: number; week: number };
    refreshing: boolean;
    failed: boolean;
  };
  // Messages waiting for a busy chat, by thread key.
  queued?: Record<string, number>;
  // Agents each chat has running now, by thread key: what each was asked, and its latest step.
  agents?: Record<string, LiveAgent[]>;
  // Who answers in the chats: "Claude", or "Agent" for any other CLI.
  agentName: string;
  // Thread keys with a chat turn running.
  busy: string[];
}

export interface SearchHit {
  project: string;
  path: string;
  title: string;
  snippet: string;
}

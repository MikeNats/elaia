import type { ChatTokens, Ticket, TokenRow } from './ticket';
import type { ProviderLimits } from './limits';
import type { LiveAgent } from './live';
import type { EntryAction } from './thread';

// An epic and how far each of its tickets is, for the tree.
export interface EpicView {
  slug: string;
  title: string;
  status: string;
  tickets: { key: string; title: string; ticketId: string | null; state: string }[];
}

// What a ticket waits for now, and the buttons for it: the bar at the bottom of its chat.
export interface TicketNext {
  text: string;
  actions: EntryAction[];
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
  // The next step of each open ticket, by ticket id.
  next: Record<string, TicketNext>;
  error: string | null;
}

// A dot in the tree: a question waits for your answer, or there is something new.
export type Attention = 'waiting' | 'new';

export interface Snapshot {
  projects: ProjectState[];
  // By thread key. Threads with nothing to say are left out.
  attention?: Record<string, Attention>;
  // How chats treat commands outside your allow list.
  permissions?: 'ask' | 'auto';
  // The models a chat can pick (from the agent in use), and the one picked per thread key.
  models?: { id: string; label: string }[];
  chosenModels?: Record<string, string>;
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

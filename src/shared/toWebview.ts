import type { InspectView } from './inspect';
import type { Snapshot } from './snapshot';
import type { ThreadEntry, ThreadRef } from './thread';

// Host → webview.
export type ToWebview =
  | { type: 'snapshot'; snapshot: Snapshot }
  | { type: 'thread'; ref: ThreadRef; entries: ThreadEntry[] }
  | { type: 'entries'; ref: ThreadRef; entries: ThreadEntry[] }
  // Open this thread now, e.g. the ticket you just created.
  | { type: 'focus'; ref: ThreadRef }
  // The Elaia tab is in its own window: it shows its own tree (the sidebar cannot come along).
  | { type: 'own-window'; on: boolean }
  | { type: 'error'; text: string }
  // A ticket was closed or cancelled: a page showing its chat goes back to the project chat.
  | { type: 'closed'; ref: ThreadRef }
  // A ticket chat's Inspect: its live code, moments, comments and map.
  | { type: 'inspect'; ref: ThreadRef; view: InspectView };

import type { InspectView } from '../inspect';
import type { ScreenState } from './screenState';
import type { ChatLine, ChatRef } from '../chatLine';

// Host → webview.
export type ToWebview =
  | { type: 'snapshot'; snapshot: ScreenState }
  | { type: 'thread'; ref: ChatRef; entries: ChatLine[] }
  | { type: 'entries'; ref: ChatRef; entries: ChatLine[] }
  // Open this thread now, e.g. the ticket you just created.
  | { type: 'focus'; ref: ChatRef }
  // The Elaia tab is in its own window: it shows its own tree (the sidebar cannot come along).
  | { type: 'own-window'; on: boolean }
  | { type: 'error'; text: string }
  // A ticket was closed or cancelled: a page showing its chat goes back to the project chat.
  | { type: 'closed'; ref: ChatRef }
  // A ticket chat's Inspect: its live code, moments, comments and map.
  | { type: 'inspect'; ref: ChatRef; view: InspectView };

import {
  MAIN_CHAT,
  sameRef,
  chatKey,
  type ScreenState,
  type ChatLine,
  type InspectView,
  type ChatRef,
  type ToWebview,
} from '@/shared';

export interface ViewState {
  snapshot: ScreenState;
  // Loaded threads by key. A thread loads when you open it, then grows live.
  threads: Record<string, ChatLine[]>;
  selected: ChatRef | null;
  error: string | null;
  // The Elaia tab is in its own window, so it shows its own tree.
  ownWindow: boolean;
  // Each ticket chat's Inspect, by thread key.
  inspect: Record<string, InspectView>;
}

export type ViewAction = ToWebview | { type: 'select'; ref: ChatRef } | { type: 'dismiss-error' };

export const initialState: ViewState = {
  snapshot: { projects: [], agentName: 'Claude', busy: [] },
  threads: {},
  selected: null,
  error: null,
  ownWindow: false,
  inspect: {},
};

export function reduce(state: ViewState, action: ViewAction): ViewState {
  switch (action.type) {
    case 'snapshot':
      return { ...state, snapshot: action.snapshot };
    case 'own-window':
      return { ...state, ownWindow: action.on };
    case 'thread':
      return { ...state, threads: { ...state.threads, [chatKey(action.ref)]: action.entries } };
    case 'entries': {
      const key = chatKey(action.ref);
      const loaded = state.threads[key];
      if (!loaded) return state;
      return { ...state, threads: { ...state.threads, [key]: [...loaded, ...action.entries] } };
    }
    case 'focus':
    case 'select':
      return { ...state, selected: action.ref };
    case 'error':
      return { ...state, error: action.text };
    case 'dismiss-error':
      return { ...state, error: null };
    case 'closed':
      return sameRef(state.selected, action.ref)
        ? { ...state, selected: { project: action.ref.project, thread: MAIN_CHAT } }
        : state;
    case 'inspect':
      return { ...state, inspect: { ...state.inspect, [chatKey(action.ref)]: action.view } };
  }
}

import {
  PROJECT_THREAD,
  sameRef,
  threadKey,
  type Snapshot,
  type ThreadEntry,
  type InspectView,
  type ThreadRef,
  type ToWebview,
} from '@/shared';

export interface ViewState {
  snapshot: Snapshot;
  // Loaded threads by key. A thread loads when you open it, then grows live.
  threads: Record<string, ThreadEntry[]>;
  selected: ThreadRef | null;
  error: string | null;
  // The Elaia tab is in its own window, so it shows its own tree.
  ownWindow: boolean;
  // Each ticket chat's Inspect, by thread key.
  inspect: Record<string, InspectView>;
}

export type ViewAction = ToWebview | { type: 'select'; ref: ThreadRef } | { type: 'dismiss-error' };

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
      return { ...state, threads: { ...state.threads, [threadKey(action.ref)]: action.entries } };
    case 'entries': {
      const key = threadKey(action.ref);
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
        ? { ...state, selected: { project: action.ref.project, thread: PROJECT_THREAD } }
        : state;
    case 'inspect':
      return { ...state, inspect: { ...state.inspect, [threadKey(action.ref)]: action.view } };
  }
}

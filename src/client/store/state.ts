import { useCallback, useEffect, useReducer, useRef } from 'react';
import {
  MAIN_CHAT,
  sameRef,
  chatKey,
  type ScreenState,
  type ChatLine,
  type ChatRef,
  type ToClient,
  type Typing,
} from '@/shared';
import { post, saveState, vscodeApi } from '@/client/services/toServer';

export interface ViewState {
  snapshot: ScreenState;
  // Loaded threads by key. A thread loads when you open it, then grows live.
  threads: Record<string, ChatLine[]>;
  // The words the agent is typing now, by thread key.
  typing: Record<string, Typing>;
  selected: ChatRef | null;
  error: string | null;
  // The Elaia tab is in its own window, so it shows its own tree.
  ownWindow: boolean;
}

export type ViewAction = ToClient | { type: 'select'; ref: ChatRef } | { type: 'dismiss-error' };

export const initialState: ViewState = {
  snapshot: { projects: [], busy: [] },
  threads: {},
  typing: {},
  selected: null,
  error: null,
  ownWindow: false,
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
    case 'typing': {
      const typing = { ...state.typing };
      if (action.typing) typing[chatKey(action.ref)] = action.typing;
      else delete typing[chatKey(action.ref)];
      return { ...state, typing };
    }
    // The message box of that chat listens for it itself.
    case 'voice':
      return state;
    case 'closed':
      return sameRef(state.selected, action.ref)
        ? { ...state, selected: { project: action.ref.project, thread: MAIN_CHAT } }
        : state;
  }
}

function savedSelection(): ChatRef | null {
  const saved = vscodeApi().getState() as { selected?: ChatRef } | null;
  return saved?.selected ?? null;
}

// The webview's link to the host: messages in, state out, and the open thread remembered.
export function useServer() {
  const [state, dispatch] = useReducer(reduce, initialState, (s) => ({
    ...s,
    selected: savedSelection(),
  }));

  const shown = useRef(state.selected);
  shown.current = state.selected;

  useEffect(() => {
    const onMessage = (event: MessageEvent<ToClient>) => {
      const m = event.data;
      dispatch(m);
      if (m.type === 'focus') post({ type: 'open-thread', ...m.ref });
      if (m.type === 'closed' && sameRef(shown.current, m.ref))
        post({ type: 'open-thread', project: m.ref.project, thread: MAIN_CHAT });
    };
    window.addEventListener('message', onMessage);
    post({ type: 'ready' });
    const selected = savedSelection();
    if (selected) post({ type: 'open-thread', ...selected });
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    saveState({ selected: state.selected });
  }, [state.selected]);

  const select = useCallback((ref: ChatRef) => {
    dispatch({ type: 'select', ref });
    post({ type: 'open-thread', ...ref });
  }, []);

  const local = useCallback((action: ViewAction) => dispatch(action), []);
  return { state, select, post, local };
}

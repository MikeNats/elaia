import { useCallback, useEffect, useReducer } from 'react';
import type { ChatRef, ToWebview } from '@/shared';
import { post } from '../services/toServer';
import { ErrorBanner } from '../components/ErrorBanner';
import { ProjectTree } from '../features/tree/ProjectTree';
import { UsageBar } from '../features/chatBar/UsageBar';
import { initialState, reduce } from '../store/state';

// What the sidebar needs from the host: the projects, and which thread the panel shows.
const WANTED = new Set<ToWebview['type']>(['snapshot', 'focus', 'error']);

// The sidebar: projects, epics and tickets. A click shows that thread in the Elaia panel.
export function Sidebar() {
  const [state, dispatch] = useReducer(reduce, initialState);
  useEffect(() => {
    document.body.classList.add('in-sidebar');
    const onMessage = (event: MessageEvent<ToWebview>) => {
      if (WANTED.has(event.data.type)) dispatch(event.data);
    };
    window.addEventListener('message', onMessage);
    post({ type: 'ready' });
    return () => window.removeEventListener('message', onMessage);
  }, []);
  const select = useCallback((ref: ChatRef) => {
    dispatch({ type: 'select', ref });
    post({ type: 'show-thread', ...ref });
  }, []);
  return (
    <>
      <ErrorBanner text={state.error} onDismiss={() => dispatch({ type: 'dismiss-error' })} />
      <UsageBar usage={state.snapshot.usage} />
      <ProjectTree
        projects={state.snapshot.projects}
        selected={state.selected}
        attention={state.snapshot.attention}
        working={Object.keys(state.snapshot.agents ?? {})}
        post={post}
        onSelect={select}
      />
    </>
  );
}

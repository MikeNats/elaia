import { useEffect } from 'react';
import { chatKey } from '@/shared';
import { ChatColumn } from '../templates/ChatColumn';
import { ErrorBanner } from '../components/ErrorBanner';
import { OwnTree } from '../features/tree/OwnTree';
import { Splitter } from '../components/Splitter';
import { TerminalBar } from '../templates/TerminalBar';
import { TicketFacts } from '../features/facts/TicketFacts';
import { useColumns } from '../store/useColumns';
import { useHost } from '../store/useServer';

// The Elaia tab: the thread · the facts, and the Terminal bar under them. The tree is in VS
// Code's sidebar, next to it, or in the tab itself while the tab has its own window.
export function ElaiaTab() {
  const { state, select, post, local } = useHost();
  const columns = useColumns(state.ownWindow);
  const ref = state.selected;
  const project = ref ? state.snapshot.projects.find((p) => p.path === ref.project) : undefined;
  const ticket = ref && project ? (project.tickets.find((t) => t.id === ref.thread) ?? null) : null;
  const key = ref ? chatKey(ref) : '';
  const buttons = state.snapshot.buttons?.[key];
  const names = buttons?.buttons.map((b) => b.label).join() ?? '';
  // A button must be seen: buttons new to this chat bring the right column back if it was away.
  useEffect(() => {
    if (names) columns.openRight();
  }, [key, names, columns.openRight]);

  return (
    <div className="app">
      <div className="layout" style={{ gridTemplateColumns: columns.template }}>
        {state.ownWindow && <OwnTree state={state} select={select} post={post} />}
        {state.ownWindow && <Splitter side="left" {...columns} />}
        <main className="column center">
          <ErrorBanner text={state.error} onDismiss={() => local({ type: 'dismiss-error' })} />
          {ref ? (
            <ChatColumn state={state} threadRef={ref} post={post} />
          ) : (
            <div className="empty">
              <h2>Pick a project chat or a ticket on the left.</h2>
              <p className="muted">Or add a project.</p>
            </div>
          )}
        </main>
        <Splitter side="right" {...columns} />
        <aside className="right" inert={columns.rightClosed}>
          {/* Fixed width inside a column that shrinks: the panel slides out, text never reflows. */}
          <div className="column right-inner" style={{ width: columns.widths.right }}>
            {ref && project && (
              <TicketFacts
                project={project}
                ticket={ticket}
                threadRef={ref}
                agents={state.snapshot.agents?.[key]}
                coderLines={state.snapshot.coderLines?.[key]}
                entries={state.threads[key] ?? []}
                buttons={buttons}
                post={post}
              />
            )}
          </div>
        </aside>
      </div>
      <TerminalBar project={ref?.project ?? null} ownWindow={state.ownWindow} post={post} />
    </div>
  );
}

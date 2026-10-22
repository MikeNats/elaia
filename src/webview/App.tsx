import { threadKey } from '@/shared';
import { ChatColumn } from './ChatColumn';
import { ErrorBanner } from './ErrorBanner';
import { OwnTree, WindowButton } from './OwnWindow';
import { Splitter } from './Splitter';
import { TerminalBar } from './TerminalBar';
import { TicketFacts } from './TicketFacts';
import { useColumns } from './useColumns';
import { useHost } from './useHost';

// The Elaia tab: the thread · the facts, and the Terminal bar under them. The tree is in VS
// Code's sidebar, next to it, or in the tab itself while the tab has its own window.
export function App() {
  const { state, select, post, local } = useHost();
  const columns = useColumns(state.ownWindow);
  const ref = state.selected;
  const project = ref ? state.snapshot.projects.find((p) => p.path === ref.project) : undefined;
  const ticket = ref && project ? (project.tickets.find((t) => t.id === ref.thread) ?? null) : null;
  const windowButton = <WindowButton own={state.ownWindow} post={post} />;

  return (
    <div className="app">
      <div className="layout" style={{ gridTemplateColumns: columns.template }}>
        {state.ownWindow && <OwnTree state={state} select={select} post={post} />}
        {state.ownWindow && <Splitter side="left" {...columns} />}
        <main className="column center">
          <ErrorBanner text={state.error} onDismiss={() => local({ type: 'dismiss-error' })} />
          {ref ? (
            <ChatColumn
              state={state}
              threadRef={ref}
              ticket={ticket}
              tools={windowButton}
              post={post}
            />
          ) : (
            <div className="empty">
              <h2>Pick a project chat or a ticket on the left.</h2>
              <p className="muted">Or add a project. Elaia sets up a workflow tool in it.</p>
              {windowButton}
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
                agents={state.snapshot.agents?.[threadKey(ref)]}
                entries={state.threads[threadKey(ref)] ?? []}
                inspect={state.inspect[threadKey(ref)]}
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

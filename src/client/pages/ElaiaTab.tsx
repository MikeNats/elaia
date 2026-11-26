import { useEffect, useRef, useState, useCallback } from 'react';
import { chatKey, epicSlugOf, MAIN_CHAT, SETTINGS_PAGE, todoOf, type ChatRef } from '@/shared';
import { OwnTree } from '@/client/features/tree/Tree';
import { TerminalBar } from '@/client/features/terminal/TerminalBar';
import { RightColumn } from '@/client/features/rightColumn/RightColumn';
import { useServer, type ViewState } from '@/client/store/state';
import { barOf } from '@/client/features/chatBar/ChatBar';
import { type Post, saveState, vscodeApi } from '@/client/services/toServer';
import { Chat } from '@/client/features/chat/Chat';
import { SettingsPage } from '@/client/features/settings/SettingsPage';

// The Elaia tab: the thread · the facts, and the Terminal bar under them. The tree is in VS
// Code's sidebar, next to it, or in the tab itself while the tab has its own window.
export function ElaiaTab() {
  const { state, select, post, local } = useServer();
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
          {ref && project && ref.thread === SETTINGS_PAGE ? (
            <SettingsPage
              project={project}
              post={post}
              debugMode={state.snapshot.debugMode === true}
            />
          ) : ref ? (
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
            {ref && project && ref.thread !== SETTINGS_PAGE && (
              <RightColumn
                project={project}
                ticket={ticket}
                threadRef={ref}
                agents={state.snapshot.agents?.[key]}
                coderNow={state.snapshot.coderNow?.[key]}
                busy={state.snapshot.busy.includes(key)}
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

function titleOf(state: ViewState, ref: ChatRef): string {
  const project = state.snapshot.projects.find((p) => p.path === ref.project);
  if (ref.thread === MAIN_CHAT) return `${project?.name ?? ref.project} › Project chat`;
  const plain = project?.chats?.find((c) => c.thread === ref.thread);
  if (plain) return `Chat: ${plain.title}`;
  const todo = todoOf(ref.thread);
  const planned = project?.epics
    .find((e) => e.slug === todo?.slug)
    ?.tickets.find((t) => t.key === todo?.key);
  if (todo) return `${project?.name ?? ''} › Ticket: ${planned?.title ?? todo.key} (not started)`;
  const slug = epicSlugOf(ref.thread);
  const epic = project?.epics.find((e) => e.slug === slug);
  if (slug) return `${project?.name ?? ''} › Epic: ${epic?.title ?? slug}`;
  const ticket = project?.tickets.find((t) => t.id === ref.thread);
  return `${project?.name ?? ''} › Ticket: ${ticket?.title ?? ref.thread}`;
}

// An epic ticket that has not started: what it waits for, in plain words.
function todoNote(state: ViewState, ref: ChatRef): string | null {
  const todo = todoOf(ref.thread);
  if (!todo) return null;
  const project = state.snapshot.projects.find((p) => p.path === ref.project);
  const epic = project?.epics.find((e) => e.slug === todo.slug);
  const planned = epic?.tickets.find((t) => t.key === todo.key);
  const ask = 'To change it, ask in the epic chat.';
  if (epic?.status === 'proposed') return `Not started: the epic waits for your OK. ${ask}`;
  const blockers = (planned?.dependsOn ?? [])
    .map((key) => epic?.tickets.find((t) => t.key === key))
    .filter((t) => t !== undefined && t.state !== 'merged');
  if (blockers.length === 0) return `Not started yet: it starts when the epic runs it. ${ask}`;
  const names = blockers.map((t) =>
    t?.state === 'cancelled' ? `${t.title} (cancelled)` : t?.title,
  );
  return `Blocked by: ${names.join(', ')}. It starts once that work is merged. ${ask}`;
}

// The chat in the middle.
export function ChatColumn(p: { state: ViewState; threadRef: ChatRef; post: Post }) {
  const { state, threadRef: ref, post } = p;
  const key = chatKey(ref);
  const entries = state.threads[key] ?? [];
  return (
    <Chat
      title={titleOf(state, ref)}
      threadRef={ref}
      entries={entries}
      busy={state.snapshot.busy.includes(key)}
      queued={state.snapshot.queued?.[key]}
      bar={barOf(state.snapshot, ref)}
      todoNote={todoNote(state, ref)}
      agentName={state.snapshot.agentName}
      typing={state.typing[key]}
      post={post}
    />
  );
}

export function ErrorBanner({ text, onDismiss }: { text: string | null; onDismiss(): void }) {
  if (!text) return null;
  return (
    <div className="banner-error" role="alert">
      <span>{text}</span>
      <button className="link" onClick={onDismiss}>
        Dismiss
      </button>
    </div>
  );
}

interface SplitterProps {
  // Which side column this handle sizes. Left grows when dragged right, right when dragged left.
  side: Side;
  widths: Record<Side, number>;
  resize(side: Side, width: number): void;
  reset(side: Side): void;
  // The right column can slide away; while it is away the handle only shows the open button.
  rightClosed: boolean;
  toggleRight(): void;
}

const STEP = 16;

// A drag handle between two columns. Double-click puts the default width back.
export function Splitter({ side, widths, resize, reset, rightClosed, toggleRight }: SplitterProps) {
  const start = useRef<{ x: number; width: number } | null>(null);
  const [active, setActive] = useState(false);
  const width = widths[side];
  const sign = side === 'left' ? 1 : -1;
  const closed = side === 'right' && rightClosed;
  const stop = () => {
    start.current = null;
    setActive(false);
  };

  return (
    <div
      className={`splitter${active ? ' active' : ''}${closed ? ' closed' : ''}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${side} column`}
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      onPointerDown={(e) => {
        if (closed) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, width };
        setActive(true);
      }}
      onPointerMove={(e) => {
        if (start.current) resize(side, start.current.width + sign * (e.clientX - start.current.x));
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onDoubleClick={() => !closed && reset(side)}
      onKeyDown={(e) => {
        if (closed) return;
        if (e.key === 'ArrowLeft') resize(side, width - sign * STEP);
        if (e.key === 'ArrowRight') resize(side, width + sign * STEP);
      }}
    >
      {side === 'right' && (
        <button
          className="splitter-toggle"
          title={closed ? 'Show the ticket panel' : 'Hide the ticket panel'}
          aria-label={closed ? 'Show the ticket panel' : 'Hide the ticket panel'}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={toggleRight}
        >
          {closed ? '‹' : '›'}
        </button>
      )}
    </div>
  );
}

export type Side = 'left' | 'right';
type Widths = Record<Side, number>;

const DEFAULT: Widths = { left: 260, right: 320 };
const MIN_SIDE = 160;
const MIN_CENTER = 320;

function saved(): { widths?: Partial<Widths>; rightClosed?: boolean } | null {
  return vscodeApi().getState() as { widths?: Partial<Widths>; rightClosed?: boolean } | null;
}

// The facts column's width in pixels; the thread takes the rest. The facts column can also
// slide away. Both are remembered per panel. (`left` stays for widths saved before.)
export function useColumns(withLeft = false) {
  const [widths, setWidths] = useState<Widths>(() => ({ ...DEFAULT, ...saved()?.widths }));
  const [rightClosed, setRightClosed] = useState(() => saved()?.rightClosed === true);

  useEffect(() => {
    saveState({ widths, rightClosed });
  }, [widths, rightClosed]);

  const resize = useCallback((side: Side, width: number) => {
    setWidths((now) => {
      const other = side === 'left' ? now.right : now.left;
      const max = Math.max(MIN_SIDE, window.innerWidth - other - MIN_CENTER);
      return { ...now, [side]: Math.round(Math.min(max, Math.max(MIN_SIDE, width))) };
    });
  }, []);

  const reset = useCallback((side: Side) => resize(side, DEFAULT[side]), [resize]);
  const toggleRight = useCallback(() => setRightClosed((closed) => !closed), []);
  const openRight = useCallback(() => setRightClosed(false), []);
  const right = `minmax(0, 1fr) 5px ${rightClosed ? 0 : widths.right}px`;
  const template = withLeft ? `${widths.left}px 5px ${right}` : right;
  return { widths, resize, reset, rightClosed, toggleRight, openRight, template };
}

import { epicSlugOf, MAIN_CHAT, chatKey, todoOf, type ChatRef, type Ticket } from '@/shared';
import { barOf } from '../features/chatBar/barInfo';
import type { Post } from '../services/toServer';
import { InspectCode } from '../features/inspect/InspectCode';
import { Chat } from '../features/chat/Chat';
import type { ViewState } from '../store/state';
import { inspectWords, useInspectNav, type InspectAction } from '../features/inspect/useInspect';

function titleOf(state: ViewState, ref: ChatRef): string {
  const project = state.snapshot.projects.find((p) => p.path === ref.project);
  if (ref.thread === MAIN_CHAT) return `${project?.name ?? ref.project} › Project chat`;
  const todo = todoOf(ref.thread);
  const planned = project?.epics
    .find((e) => e.slug === todo?.slug)
    ?.tickets.find((t) => t.key === todo?.key);
  if (todo) return `${project?.name ?? ''} › ${planned?.title ?? todo.key} (not started)`;
  const slug = epicSlugOf(ref.thread);
  const epic = project?.epics.find((e) => e.slug === slug);
  if (slug) return `${project?.name ?? ''} › Epic: ${epic?.title ?? slug}`;
  const ticket = project?.tickets.find((t) => t.id === ref.thread);
  return `${project?.name ?? ''} › ${ticket?.title ?? ref.thread}`;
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

// The chat in the middle. A ticket chat has the Inspect switch; with it on, the live code sits
// over the chat, and pause, continue, next, back and live typed alone act like its buttons.
export function ChatColumn(p: {
  state: ViewState;
  threadRef: ChatRef;
  ticket: Ticket | null;
  post: Post;
}) {
  const { state, threadRef: ref, ticket, post } = p;
  const key = chatKey(ref);
  const view = ticket ? state.inspect[key] : undefined;
  const nav = useInspectNav(view, key);
  const entries = state.threads[key] ?? [];
  const control = (action: InspectAction) =>
    post({ type: 'inspect-control', project: ref.project, ticket: ref.thread, action });
  const toggle = ticket && (
    <button
      className={`link inspect-toggle${view?.on ? ' on' : ''}`}
      title={view?.problem ?? 'Follow the coder live, and learn why'}
      onClick={() =>
        post({ type: 'inspect', project: ref.project, ticket: ref.thread, on: !view?.on })
      }
    >
      {view?.on ? '● Inspect' : '○ Inspect'}
    </button>
  );
  return (
    <Chat
      title={titleOf(state, ref)}
      threadRef={ref}
      entries={entries}
      agentName={state.snapshot.agentName}
      busy={state.snapshot.busy.includes(key)}
      queued={state.snapshot.queued?.[key]}
      bar={barOf(state.snapshot, ref)}
      tools={toggle}
      top={view?.on && ticket && <InspectCode {...{ view, nav, control, post }} threadRef={ref} />}
      words={inspectWords(view, nav, control)}
      todoNote={todoNote(state, ref)}
      post={post}
    />
  );
}

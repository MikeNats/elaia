import type { ReactNode } from 'react';
import {
  epicSlugOf,
  PROJECT_THREAD,
  threadKey,
  todoOf,
  type ThreadRef,
  type Ticket,
} from '@/shared';
import { barOf } from './barInfo';
import type { Post } from './host';
import { InspectCode } from './InspectCode';
import { Thread } from './Thread';
import type { ViewState } from './state';
import { inspectWords, useInspectNav, type InspectAction } from './useInspect';

function titleOf(state: ViewState, ref: ThreadRef): string {
  const project = state.snapshot.projects.find((p) => p.path === ref.project);
  if (ref.thread === PROJECT_THREAD) return `${project?.name ?? ref.project} › Project chat`;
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

// The chat in the middle. A ticket chat has the Inspect switch; with it on, the live code sits
// over the chat, and pause, continue, next, back and live typed alone act like its buttons.
export function ChatColumn(p: {
  state: ViewState;
  threadRef: ThreadRef;
  ticket: Ticket | null;
  tools: ReactNode;
  post: Post;
}) {
  const { state, threadRef: ref, ticket, post } = p;
  const key = threadKey(ref);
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
    <Thread
      title={titleOf(state, ref)}
      threadRef={ref}
      entries={entries}
      agentName={state.snapshot.agentName}
      busy={state.snapshot.busy.includes(key)}
      queued={state.snapshot.queued?.[key]}
      bar={barOf(state.snapshot, ref)}
      tools={
        <>
          {toggle}
          {p.tools}
        </>
      }
      top={
        view?.on &&
        ticket && (
          <InspectCode
            {...{ view, nav, entries, control, post }}
            builder={ticket.builder}
            threadRef={ref}
          />
        )
      }
      words={inspectWords(view, nav, control)}
      post={post}
    />
  );
}

import { chatKey, type ChatRef } from '@/shared';
import { barOf } from '../features/chatBar/barInfo';
import { ErrorBanner } from '../components/ErrorBanner';
import { Chat } from '../features/chat/Chat';
import { useHost } from '../store/useServer';

// The chat under a review: one ticket's thread and nothing else.
export function ChatPanel({ threadRef }: { threadRef: ChatRef }) {
  const { state, post, local } = useHost(threadRef);
  const project = state.snapshot.projects.find((p) => p.path === threadRef.project);
  const ticket = project?.tickets.find((t) => t.id === threadRef.thread);
  return (
    <div className="thread-only">
      <ErrorBanner text={state.error} onDismiss={() => local({ type: 'dismiss-error' })} />
      <Chat
        title={`${project?.name ?? ''} › ${ticket?.title ?? threadRef.thread}`}
        threadRef={threadRef}
        entries={state.threads[chatKey(threadRef)] ?? []}
        agentName={state.snapshot.agentName}
        busy={state.snapshot.busy.includes(chatKey(threadRef))}
        queued={state.snapshot.queued?.[chatKey(threadRef)]}
        bar={barOf(state.snapshot, threadRef)}
        post={post}
      />
    </div>
  );
}

import type { ChatLine, ChatRef } from '@/shared';
import type { Post } from '../../services/toServer';

// Show me: the chat draws this message as a picture. On the agent's words and on cards only.
export function ShowMe({
  entry,
  threadRef,
  post,
}: {
  entry: ChatLine;
  threadRef: ChatRef;
  post: Post;
}) {
  return (
    <button
      className="link show-me"
      title="Draw this as a picture in the chat"
      onClick={() => post({ type: 'show-me', ...threadRef, text: entry.text })}
    >
      Show me
    </button>
  );
}

import type { ThreadRef, TicketNext } from '@/shared';
import { Actions } from './Actions';
import type { Post } from './host';

// The ticket's next step, fixed above the message box: it never scrolls away.
export function NextBar({
  next,
  threadRef,
  post,
}: {
  next: TicketNext;
  threadRef: ThreadRef;
  post: Post;
}) {
  return (
    <div className="next-bar" role="status">
      <div className="next-text">{next.text}</div>
      <Actions actions={next.actions} threadRef={threadRef} post={post} />
    </div>
  );
}

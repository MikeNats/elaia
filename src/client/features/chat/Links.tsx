import type { ChatLine, ChatRef } from '@/shared';
import type { Post } from '../../services/toServer';

// What still opens from a chat line: another chat. It holds nothing. Any other saved button is
// from an old chat, and never shows.
export function Links(p: { entry: ChatLine; threadRef: ChatRef; post: Post }) {
  const links = (p.entry.actions ?? []).filter((a) => a.kind === 'open');
  if (links.length === 0) return null;
  return (
    <div className="entry-actions">
      {links.map((a) => (
        <button
          key={a.value}
          onClick={() =>
            p.post({ type: 'show-thread', project: p.threadRef.project, thread: a.value })
          }
        >
          {a.label}
        </button>
      ))}
    </div>
  );
}

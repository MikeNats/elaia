import { liveActions, type ChatLine, type ChatRef } from '@/shared';
import { keyOf } from '../cards/cardKey';
import { Actions } from '../cards/Buttons';
import { ENTRY_ICONS, time } from '../../utils/format';
import type { Post } from '../../services/toServer';
import { Markdown } from '../../components/Markdown';
import { ShowMe } from './ShowMe';

// Cards that ask you something and run reports are Markdown;
// one-line events are plain text.
const needsMarkdown = (entry: ChatLine) =>
  entry.kind === 'approval' || (entry.source === 'tool' && entry.text.includes('\n'));

// A workflow tool event, a tool call, an error: a short line with its icon.
// What the ticket is, at the top of its chat: a card, not an event line.
function Intro({ entry }: { entry: ChatLine }) {
  return (
    <div className="ticket-intro">
      <Markdown text={entry.text} />
    </div>
  );
}

export function Line({
  entry,
  threadRef,
  post,
}: {
  entry: ChatLine;
  threadRef: ChatRef;
  post: Post;
}) {
  if (entry.kind === 'intro') return <Intro entry={entry} />;
  return (
    <div className={`entry entry-${entry.kind}${entry.shown ? '' : ' entry-detail'}`}>
      <span className="entry-icon" aria-hidden="true">
        {ENTRY_ICONS[entry.kind]}
      </span>
      <div className="entry-body">
        {needsMarkdown(entry) ? (
          <Markdown text={entry.text} />
        ) : (
          <div className="entry-text">
            {entry.text} <span className="entry-time">{time(entry.at)}</span>
          </div>
        )}
        <Actions
          actions={liveActions(entry)}
          card={keyOf(entry)}
          threadRef={threadRef}
          post={post}
        />
        {entry.shown && liveActions(entry).length > 0 && (
          <ShowMe entry={entry} threadRef={threadRef} post={post} />
        )}
      </div>
    </div>
  );
}

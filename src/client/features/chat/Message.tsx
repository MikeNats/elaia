import { isOldButton, liveActions, type ChatLine, type ChatRef } from '@/shared';
import { keyOf } from '../cards/cardKey';
import { Actions } from '../cards/Buttons';
import { time } from '../../utils/format';
import type { Post } from '../../services/toServer';
import { Markdown } from '../../components/Markdown';
import { photoUrl } from '../write/photos';
import { ShowMe } from './ShowMe';

export type Speaker = 'you' | 'agent';

// You and the agent talk in messages. Everything else (the tool, tool calls, errors) is an Entry.
export function speakerOf(entry: ChatLine): Speaker | null {
  if (entry.kind === 'you') return 'you';
  if (entry.source !== 'chat') return null;
  // The agent's own yes/no question is speech. An old refused-tool card (it has Allow) is not.
  const actions = entry.actions ?? [];
  const asked = actions.some((a) => a.kind === 'reply') && !actions.some(isOldButton);
  return entry.kind === 'agent' || entry.kind === 'question' || (entry.kind === 'approval' && asked)
    ? 'agent'
    : null;
}

interface MessageProps {
  entry: ChatLine;
  speaker: Speaker;
  // Same speaker as the message above: no name line again.
  continued: boolean;
  threadRef: ChatRef;
  post: Post;
}

export function Message({ entry, speaker, continued, threadRef, post }: MessageProps) {
  return (
    <div className={`message message-${speaker}${continued ? ' continued' : ''}`}>
      {!continued && (
        <div className="message-head">
          <span className="message-name">{speaker === 'you' ? 'You' : 'Claude'}</span>
          <span className="message-time">{time(entry.at)}</span>
        </div>
      )}
      {speaker === 'agent' ? (
        <Markdown text={entry.text} />
      ) : (
        <div className="entry-text">{entry.text}</div>
      )}
      {entry.images && entry.images.length > 0 && (
        <div className="message-photos">
          {entry.images.map((file) => (
            <img key={file} src={photoUrl(file)} alt="" />
          ))}
        </div>
      )}
      <Actions actions={liveActions(entry)} card={keyOf(entry)} threadRef={threadRef} post={post} />
      {speaker === 'agent' && <ShowMe entry={entry} threadRef={threadRef} post={post} />}
    </div>
  );
}

import type { ChatRef } from '@/shared';
import { NO_BAR, type ChatBarInfo } from '../chatBar/barInfo';
import { ChatBar } from '../chatBar/ChatBar';
import type { Post } from '../../services/toServer';
import { PhotoChips } from './PhotoChips';
import { useMessage } from './useMessage';

const placeholder = (busy: boolean, canClear: boolean) =>
  busy
    ? 'The agent is working. Your message waits and goes next.'
    : canClear
      ? 'Tell me the next feature or epic. Enter sends, Shift+Enter is a new line.'
      : 'Type a message. Enter sends, Shift+Enter is a new line.';

// While the agent works you can still send: the message waits and goes next. Photos come from
// + or a paste; the bar under the words holds the buttons.
export function MessageBox(p: {
  threadRef: ChatRef;
  busy: boolean;
  queued?: number;
  canClear?: boolean;
  bar?: ChatBarInfo;
  words?: (word: string) => boolean;
  post: Post;
}) {
  const { threadRef, busy, queued = 0, canClear = false, bar = NO_BAR, post } = p;
  const m = useMessage(threadRef, post, p.words);
  const waiting = queued === 1 ? '1 message waits' : `${queued} messages wait`;
  // A / at the start, no space yet: you are picking a command.
  const typed = /^\/\S*$/.test(m.text) ? m.text.slice(1) : null;
  return (
    <div className="message-box">
      <div className="composer">
        <textarea
          ref={m.box}
          value={m.text}
          placeholder={placeholder(busy, canClear)}
          onChange={(event) => m.setText(event.target.value)}
          onKeyDown={m.onKeyDown}
          onPaste={m.onPaste}
          rows={2}
        />
        <PhotoChips photos={m.photos.photos} onRemove={m.photos.remove} />
        <ChatBar {...{ threadRef, bar, post, typed }} onFiles={m.photos.add} onCommand={m.command}>
          {canClear && <ClearLink threadRef={threadRef} busy={busy} post={post} />}
          {busy && (
            <button className="secondary" onClick={() => post({ type: 'stop', ...threadRef })}>
              Stop
            </button>
          )}
          <button onClick={m.send} disabled={m.empty}>
            Send
          </button>
        </ChatBar>
      </div>
      {m.photos.problem && <p className="small photo-problem">{m.photos.problem}</p>}
      {queued > 0 && <p className="muted small queued">{waiting} for the agent to finish.</p>}
    </div>
  );
}

// Project chat only: forget the agent; the next message starts a fresh one.
function ClearLink({ threadRef, busy, post }: { threadRef: ChatRef; busy: boolean; post: Post }) {
  return (
    <button
      className="link clear"
      disabled={busy}
      title={busy ? 'Wait for the answer, or press Stop' : 'Start a fresh agent'}
      onClick={() => post({ type: 'clear-chat', ...threadRef })}
    >
      Clear
    </button>
  );
}

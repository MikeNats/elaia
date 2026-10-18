import { useState } from 'react';
import type { ThreadEntry, ThreadRef } from '@/shared';
import { keyOf } from './cardKey';
import { Actions } from './Actions';
import { ENTRY_ICONS, time } from './format';
import type { Post } from './host';
import { Markdown } from './Markdown';

// Cards that ask you something (permissions, setup) and run reports are Markdown;
// one-line events are plain text.
const needsMarkdown = (entry: ThreadEntry) =>
  entry.kind === 'approval' || (entry.source === 'tool' && entry.text.includes('\n'));

// A workflow tool event, a tool call, an error: a short line with its icon.
// What the ticket is, at the top of its chat: a card, not an event line.
function Intro({ entry }: { entry: ThreadEntry }) {
  return (
    <div className="ticket-intro">
      <Markdown text={entry.text} />
    </div>
  );
}

// The folded part of a card: one click shows it.
function More({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="entry-more">
      <button className="link" onClick={() => setOpen(!open)}>
        {open ? 'Hide the list' : 'Show the list'}
      </button>
      {open && <Markdown text={text} />}
    </div>
  );
}

export function Entry({
  entry,
  threadRef,
  post,
}: {
  entry: ThreadEntry;
  threadRef: ThreadRef;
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
        {entry.more && <More text={entry.more} />}
        <Actions actions={entry.actions} card={keyOf(entry)} threadRef={threadRef} post={post} />
      </div>
    </div>
  );
}

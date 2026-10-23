import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { cardLine, PROJECT_THREAD, todoOf, type ThreadEntry, type ThreadRef } from '@/shared';
import { useAtBottom } from './atBottom';
import { useFileDrop } from './dropFiles';
import type { ChatBarInfo } from './barInfo';
import { Entry } from './Entry';
import { Message, speakerOf } from './Message';
import type { Post } from './host';
import { MessageBox } from './MessageBox';
import { ThreadHeader } from './ThreadHeader';

interface ThreadProps {
  title: string;
  threadRef: ThreadRef;
  entries: ThreadEntry[];
  agentName: string;
  busy: boolean;
  // Messages you sent while it was busy, still waiting.
  queued?: number;
  // What the bar under the input shows: models, effort, commands, agents.
  bar?: ChatBarInfo;
  // Buttons for the header: the main panel's Own window.
  tools?: ReactNode;
  // Shown under the header: Inspect's live code. `words`: what Inspect takes as typed commands.
  top?: ReactNode;
  words?: (word: string) => boolean;
  post: Post;
}

// You press on the chat's text to select it: the box lets go of focus. Else a copy (VS Code
// gives the panel focus back) puts focus in the box, and the selection is lost.
function letGoOfTheBox(event: MouseEvent) {
  if ((event.target as HTMLElement).closest('textarea, input, button, a, select')) return;
  const active = document.activeElement;
  if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) active.blur();
}

// One card at a time: the open one goes last, so agent text never pushes it away. The cards
// behind it wait unseen; a card that no longer fits, and every mark, never show.
function onScreen(entries: ThreadEntry[], details: boolean) {
  const { open, waiting, dropped } = cardLine(entries);
  const unseen = new Set([open, ...waiting, ...dropped]);
  const listed = entries.filter(
    (e, i) => e.kind !== 'answered' && e.kind !== 'dropped' && !unseen.has(i),
  );
  const shown = listed.filter((e) => e.shown);
  const card = open < 0 ? [] : [entries[open]!];
  return {
    hidden: listed.length - shown.length,
    visible: [...(details ? listed : shown), ...card],
  };
}

// One conversation. Only what matters shows; tool work waits behind "show details".
export function Thread(props: ThreadProps) {
  const { title, threadRef, entries, agentName, busy, queued, post } = props;
  const [details, setDetails] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const { hidden, visible } = onScreen(entries, details);

  // The main chat takes spec files: drop them here (VS Code wants Shift held while dropping).
  const mainChat = threadRef.thread === PROJECT_THREAD;
  const drop = useFileDrop(threadRef, mainChat, post);

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [visible.length]);
  useAtBottom(end, threadRef, post);

  return (
    <section className={`thread${drop.dropping ? ' dropping' : ''}`} {...drop.handlers}>
      <ThreadHeader
        {...{ title, hidden, details }}
        tools={props.tools}
        onToggle={() => setDetails(!details)}
      />
      {props.top}
      {mainChat && <p className="drop-hint">Plan an epic, tickets ask questions.</p>}
      <div className="thread-entries" onMouseDown={letGoOfTheBox}>
        {visible.map((entry, i) => {
          const key = `${entry.at}-${i}`;
          const speaker = speakerOf(entry);
          if (!speaker) return <Entry key={key} entry={entry} threadRef={threadRef} post={post} />;
          const before = visible[i - 1];
          const continued = before !== undefined && speakerOf(before) === speaker;
          return (
            <Message key={key} {...{ entry, speaker, agentName, continued, threadRef, post }} />
          );
        })}
        {busy && <p className="muted working">{agentName} is working…</p>}
        <div ref={end} />
      </div>
      {todoOf(threadRef.thread) ? (
        <p className="muted todo-note">
          This ticket has not started, so it has no chat yet. Ask about it in its epic chat.
        </p>
      ) : (
        <MessageBox
          threadRef={threadRef}
          busy={busy}
          queued={queued}
          canClear={mainChat}
          bar={props.bar}
          words={props.words}
          post={post}
        />
      )}
    </section>
  );
}

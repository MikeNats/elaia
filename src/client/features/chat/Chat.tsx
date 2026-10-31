import { useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { chatKey, MAIN_CHAT, todoOf, type ChatLine, type ChatRef } from '@/shared';
import { useAtBottom } from './atBottom';
import { useFileDrop } from '../write/dropFiles';
import type { ChatBarInfo } from '../chatBar/barInfo';
import { Line } from './Line';
import { Message, speakerOf } from './Message';
import type { Post } from '../../services/toServer';
import { MessageBox } from '../write/MessageBox';
import { ChatHeader } from './ChatHeader';
import { latestStep } from './latestStep';
import { onScreen } from './onScreen';
import { useStickToBottom } from './stickToBottom';

interface ThreadProps {
  title: string;
  threadRef: ChatRef;
  entries: ChatLine[];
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
  // An epic ticket that has not started: what it waits for.
  todoNote?: string | null;
  post: Post;
}

// You press on the chat's text to select it: the box lets go of focus. Else a copy (VS Code
// gives the panel focus back) puts focus in the box, and the selection is lost.
function letGoOfTheBox(event: MouseEvent) {
  if ((event.target as HTMLElement).closest('textarea, input, button, a, select')) return;
  const active = document.activeElement;
  if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) active.blur();
}

// One conversation. Only what matters shows; tool work waits behind "show details".
export function Chat(props: ThreadProps) {
  const { title, threadRef, entries, agentName, busy, queued, post } = props;
  const [details, setDetails] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const { hidden, visible } = onScreen(entries, details, busy);
  const step = busy ? latestStep(entries, details) : null;

  // The main chat takes spec files: drop them here (VS Code wants Shift held while dropping).
  const mainChat = threadRef.thread === MAIN_CHAT;
  const drop = useFileDrop(threadRef, mainChat, post);

  useStickToBottom(box, chatKey(threadRef));
  useAtBottom(end, threadRef, post);

  return (
    <section className={`thread${drop.dropping ? ' dropping' : ''}`} {...drop.handlers}>
      <ChatHeader
        {...{ title, hidden, details }}
        tools={props.tools}
        onToggle={() => setDetails(!details)}
      />
      {props.top}
      {mainChat && <p className="drop-hint">Plan an epic, tickets ask questions.</p>}
      <div className="thread-entries" ref={box} onMouseDown={letGoOfTheBox}>
        {visible.map((entry, i) => {
          const key = `${entry.at}-${i}`;
          const speaker = speakerOf(entry);
          if (!speaker) return <Line key={key} entry={entry} threadRef={threadRef} post={post} />;
          const before = visible[i - 1];
          const continued = before !== undefined && speakerOf(before) === speaker;
          return (
            <Message key={key} {...{ entry, speaker, agentName, continued, threadRef, post }} />
          );
        })}
        {busy && (
          <p className="muted working">
            {agentName} is working…
            {step && <span className="working-step">{step}</span>}
          </p>
        )}
        <div ref={end} />
      </div>
      {todoOf(threadRef.thread) ? (
        <p className="muted todo-note">{props.todoNote ?? 'This ticket has not started yet.'}</p>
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

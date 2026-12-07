import { useRef, useState, type MouseEvent } from 'react';
import { chatKey, MAIN_CHAT, todoOf, type ChatLine, type ChatRef, type Typing } from '@/shared';
import { useFileDrop, MessageBox, photoUrl } from '@/client/features/write/MessageBox';
import type { ChatBarInfo } from '@/client/features/chatBar/ChatBar';
import type { Post } from '@/client/services/toServer';
import { ENTRY_ICONS, time } from '@/client/utils/format';
import { Markdown } from '@/client/components/Markdown';
import { useAtBottom, useStickToBottom } from './scroll';
import { firstLine, latestStep, onScreen, typingLine } from './whatShows';
import { WorkPanel } from './WorkPanel';

interface ThreadProps {
  title: string;
  threadRef: ChatRef;
  entries: ChatLine[];
  busy: boolean;
  // Messages you sent while it was busy, still waiting.
  queued?: number;
  // What the bar under the input shows: models, effort, commands, agents.
  bar: ChatBarInfo;
  // An epic ticket that has not started: what it waits for.
  todoNote?: string | null;
  // Who answers now ("Claude", "Copilot").
  agentName?: string;
  // The words it is typing now: shown as the answer while it is written.
  typing?: Typing;
  post: Post;
}

// You press on the chat's text to select it: the box lets go of focus. Else a copy (VS Code
// gives the panel focus back) puts focus in the box, and the selection is lost.
function letGoOfTheBox(event: MouseEvent) {
  if ((event.target as HTMLElement).closest('textarea, input, button, a, select')) return;
  const active = document.activeElement;
  if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) active.blur();
}

// One conversation. Only what matters shows; tool work waits behind "show history".
export function Chat(props: ThreadProps) {
  const { title, threadRef, entries, busy, queued, post } = props;
  const agentName = props.agentName ?? 'Claude';
  const [details, setDetails] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const all = props.typing ? [...entries, typingLine(props.typing)] : entries;
  const { hidden, visible, notes } = onScreen(all, details, busy);
  const step = busy ? latestStep(all, details) : null;

  // The main chat takes spec files: drop them here (VS Code wants Shift held while dropping).
  const mainChat = threadRef.thread === MAIN_CHAT;
  const drop = useFileDrop(threadRef, mainChat, post);

  useStickToBottom(box, chatKey(threadRef));
  useAtBottom(end, threadRef, post);

  return (
    <section className={`thread${drop.dropping ? ' dropping' : ''}`} {...drop.handlers}>
      <ChatHeader {...{ title, hidden, details }} onToggle={() => setDetails(!details)} />
      {mainChat && <p className="drop-hint">Plan an epic, tickets ask questions.</p>}
      <div className="thread-entries" ref={box} onMouseDown={letGoOfTheBox}>
        {visible.map((entry, i) => {
          const key = `${entry.at}-${i}`;
          if (notes.has(entry)) return <Note key={key} entry={entry} />;
          const speaker = speakerOf(entry);
          if (!speaker) return <Line key={key} entry={entry} threadRef={threadRef} post={post} />;
          const before = visible[i - 1];
          // A new turn (after a helper finished, say) is a new message, never glued to the last.
          const sameTurn = before?.turn === entry.turn;
          const continued =
            before !== undefined && !notes.has(before) && speakerOf(before) === speaker && sameTurn;
          const name = speaker === 'you' ? 'You' : (entry.agent ?? agentName);
          return <Message key={key} {...{ entry, speaker, name, continued }} />;
        })}
        {busy && (
          <div className="muted working">
            {agentName} is working…
            {step && <span className="working-step">{step}</span>}
          </div>
        )}
        <div ref={end} />
      </div>
      <WorkPanel agents={props.bar.agents} />
      {todoOf(threadRef.thread) ? (
        <p className="muted todo-note">{props.todoNote ?? 'This ticket has not started yet.'}</p>
      ) : (
        // One box per chat: its unsent words never show in another chat.
        <MessageBox
          key={chatKey(threadRef)}
          threadRef={threadRef}
          busy={busy}
          queued={queued}
          canClear={mainChat}
          bar={props.bar}
          post={post}
        />
      )}
    </section>
  );
}

// The chat's title, and Show history.
export function ChatHeader(p: {
  title: string;
  hidden: number;
  details: boolean;
  onToggle(): void;
}) {
  return (
    <header className="thread-header">
      <h2>{p.title}</h2>
      <div className="thread-tools">
        {p.hidden > 0 && (
          <button className="link" onClick={p.onToggle}>
            {p.details ? 'Hide history' : `Show history (${p.hidden})`}
          </button>
        )}
      </div>
    </header>
  );
}

// An earlier message of this answer: one grey line in its place. Show history shows it whole.
function Note({ entry }: { entry: ChatLine }) {
  return (
    <div className="note-line">
      <span className="entry-time">{time(entry.at)}</span>
      <span className="note-text">{firstLine(entry.text)}</span>
    </div>
  );
}

// Run reports are Markdown; one-line events are plain text.
const needsMarkdown = (entry: ChatLine) => entry.source === 'tool' && entry.text.includes('\n');

// A workflow tool event, a tool call, an error: a short line with its icon.
// What the ticket is, at the top of its chat: its own box, not an event line.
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
        <Links entry={entry} threadRef={threadRef} post={post} />
      </div>
    </div>
  );
}

export type Speaker = 'you' | 'agent';

// You and the agent talk in messages. Everything else (the tool, tool calls, errors) is an Entry.
export function speakerOf(entry: ChatLine): Speaker | null {
  if (entry.kind === 'you') return 'you';
  if (entry.source !== 'chat') return null;
  return entry.kind === 'agent' || entry.kind === 'question' ? 'agent' : null;
}

interface MessageProps {
  entry: ChatLine;
  speaker: Speaker;
  // "You", or the agent that wrote it.
  name: string;
  // Same speaker as the message above: no name line again.
  continued: boolean;
}

export function Message({ entry, speaker, name, continued }: MessageProps) {
  return (
    <div className={`message message-${speaker}${continued ? ' continued' : ''}`}>
      {!continued && (
        <div className="message-head">
          <span className="message-name">{name}</span>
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
    </div>
  );
}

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

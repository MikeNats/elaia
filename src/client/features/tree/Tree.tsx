import type { ReactNode } from 'react';
import {
  MAIN_CHAT,
  type Attention,
  type ProjectState,
  type ChatRef,
  epicChat,
  type EpicView,
  chatKey,
  todoChat,
  type Ticket,
  sameRef,
} from '@/shared';
import type { Post } from '@/client/services/toServer';
import { IDLE, ticketStatus } from '@/client/utils/format';
import type { ViewState } from '@/client/store/state';
import { UsageBar } from '@/client/features/chatBar/Usage';
import { useEpicFold } from './epicFold';
import mainChat from '../../../../media/icon-main-chat.svg';
import chatBubble from '../../../../media/icon-chat.svg';
import epic from '../../../../media/icon-epic.svg';
import ticket from '../../../../media/icon-ticket.svg';

// A project's main chat: the Elaia tree from media/icon-main-chat.svg, in the text colour.
const MainChat = () => (
  <span
    className="mask-icon tree-logo"
    style={maskOf(mainChat)}
    role="img"
    aria-label="main chat"
  />
);

// A chat from the + button: the speech bubble from media/icon-chat.svg, in the text colour.
const PlainChat = () => (
  <span className="mask-icon sprig" style={maskOf(chatBubble)} role="img" aria-label="chat" />
);

interface TreeProps {
  projects: ProjectState[];
  selected: ChatRef | null;
  attention?: Record<string, Attention>;
  working?: string[];
  post: Post;
  onSelect(ref: ChatRef): void;
}

function ProjectNode({ project, ...rest }: Props) {
  return (
    <div className="tree-project">
      <div className="tree-project-header">
        <span className="tree-project-name">{project.name}</span>
        <button
          className="link tree-remove"
          title="Remove from Elaia"
          onClick={() => rest.post({ type: 'remove-project', project: project.path })}
        >
          ×
        </button>
      </div>
      {project.error && <p className="tree-error">{project.error}</p>}
      <div className="tree-chat">
        <Row
          {...rest}
          refValue={{ project: project.path, thread: MAIN_CHAT }}
          icon={<MainChat />}
          label="Project chat"
          title="project chat"
        />
      </div>
      <EpicTickets project={project} {...rest} />
    </div>
  );
}

// Your own chats, above the projects. A chat still runs in a project's folder: a new one takes
// the project of the chat you are on, else the first project.
function OwnChats({ projects, ...rest }: TreeProps) {
  const home = projects.find((p) => p.path === rest.selected?.project) ?? projects[0];
  if (!home) return null;
  return (
    <div className="tree-chats">
      <button
        className="link tree-add"
        onClick={() => rest.post({ type: 'new-chat', project: home.path })}
      >
        + New chat
      </button>
      {projects.flatMap((project) =>
        (project.chats ?? []).map((chat) => {
          const refValue = { project: project.path, thread: chat.thread };
          return (
            <div key={chatKey(refValue)} className="tree-chat">
              <Row
                {...rest}
                refValue={refValue}
                icon={<PlainChat />}
                label={`Chat: ${chat.title}`}
                title={`Chat in ${project.name}`}
              />
              <button
                className="link tree-remove"
                title="Delete this chat"
                aria-label="Delete this chat"
                onClick={() => rest.post({ type: 'delete-chat', ...refValue })}
              >
                ×
              </button>
            </div>
          );
        }),
      )}
    </div>
  );
}

export function ProjectTree({ projects, ...rest }: TreeProps) {
  return (
    <nav className="tree">
      {projects.length === 0 && <p className="muted">No projects yet.</p>}
      <OwnChats projects={projects} {...rest} />
      {projects.map((project) => (
        <ProjectNode key={project.path} project={project} {...rest} />
      ))}
      <button className="link tree-add" onClick={() => rest.post({ type: 'add-project' })}>
        + Add project
      </button>
    </nav>
  );
}

type Props = Omit<TreeProps, 'projects'> & { project: ProjectState };

function Epic({
  epic,
  project,
  ...rest
}: Omit<Props, 'project'> & { epic: EpicView; project: ProjectState }) {
  const done = epic.tickets.filter((t) => t.state === 'merged').length;
  // The epic waits for you when it, or one of its tickets, does.
  const keyOf = (thread: string) => `${project.path}::${thread}`;
  const own = rest.attention?.[keyOf(epicChat(epic.slug))] ?? null;
  const ticketWaits = epic.tickets.some(
    (t) => t.ticketId && rest.attention?.[keyOf(t.ticketId)] === 'waiting',
  );
  const { folded, toggle } = useEpicFold(keyOf(epicChat(epic.slug)));
  return (
    <div className="tree-epic">
      <div className="tree-epic-head">
        {epic.tickets.length > 0 ? (
          <button
            className="link tree-fold"
            aria-label={`Show or hide the tickets of ${epic.title}`}
            aria-expanded={!folded}
            onClick={toggle}
          >
            {folded ? '▸' : '▾'}
          </button>
        ) : (
          <span className="tree-fold" />
        )}
        <Row
          {...rest}
          refValue={{ project: project.path, thread: epicChat(epic.slug) }}
          icon={<EpicIcon />}
          label={`Epic: ${epic.title}`}
          title={`Epic chat · ${epic.status}`}
          dot={ticketWaits ? 'waiting' : own}
          extra={
            epic.tickets.length === 0
              ? 'planning…'
              : `${done}/${epic.tickets.length}${epic.status === 'proposed' ? ' · needs your OK' : ''}`
          }
        />
      </div>
      {!folded &&
        epic.tickets.map((t) => {
          const live = project.tickets.find((x) => x.id === t.ticketId);
          if (live)
            return (
              <TicketRow
                key={t.key}
                ticket={live}
                name={t.title}
                project={project.path}
                {...rest}
              />
            );
          return (
            <TodoRow key={t.key} {...rest} project={project.path} slug={epic.slug} ticket={t} />
          );
        })}
    </div>
  );
}

// Tickets grouped under their epic; tickets that belong to no epic come after, with no heading,
// at the level of an epic's own row.
export function EpicTickets({ project, ...rest }: Props) {
  const inEpic = new Set(project.epics.flatMap((e) => e.tickets.map((t) => t.ticketId)));
  const other = project.tickets.filter((t) => !inEpic.has(t.id));
  return (
    <>
      {project.epics.map((epic) => (
        <Epic key={epic.slug} epic={epic} project={project} {...rest} />
      ))}
      {other.map((ticket) => (
        <TicketRow key={ticket.id} ticket={ticket} project={project.path} {...rest} />
      ))}
    </>
  );
}

export interface RowsProps {
  selected: ChatRef | null;
  // Thread keys with an agent or a tool step running now: their ticket shows ⏳.
  working?: string[];
  attention?: Record<string, Attention>;
  post: Post;
  onSelect(ref: ChatRef): void;
}

const STATE_ICONS: Record<string, string> = { merged: '✔', cancelled: '✗' };

export function TicketRow({
  ticket,
  name,
  ...rest
}: RowsProps & { ticket: Ticket; project: string; name?: string }) {
  const status = ticketStatus(ticket);
  const working = rest.working?.includes(chatKey({ project: rest.project, thread: ticket.id }));
  return (
    <Row
      {...rest}
      refValue={{ project: rest.project, thread: ticket.id }}
      icon={working ? '⏳' : status.icon === IDLE ? <TicketIcon /> : status.icon}
      label={`Ticket: ${ticket.title ?? name ?? ticket.id}`}
      title={working ? 'working' : status.label}
    />
  );
}

// An epic's ticket that has not started (or has closed): dimmed, and a click shows its plan.
export function TodoRow({
  ticket,
  slug,
  ...rest
}: RowsProps & { ticket: EpicView['tickets'][number]; project: string; slug: string }) {
  return (
    <Row
      {...rest}
      refValue={{ project: rest.project, thread: todoChat(slug, ticket.key) }}
      icon={STATE_ICONS[ticket.state] ?? <TicketIcon />}
      label={`Ticket: ${ticket.title}`}
      title={ticket.state === 'waiting' ? 'Not started yet' : ticket.state}
      dim
    />
  );
}

export interface RowProps {
  refValue: ChatRef;
  selected: ChatRef | null;
  attention?: Record<string, Attention>;
  // Set by a parent that knows more (an epic waits when one of its tickets does).
  dot?: Attention | null;
  // Not started yet: dimmed, still clickable.
  dim?: boolean;
  onSelect(ref: ChatRef): void;
  icon: ReactNode;
  label: string;
  title: string;
  extra?: string;
}

// One clickable line in the tree: a project chat, an epic chat or a ticket.
export function Row(props: RowProps) {
  const active = sameRef(props.refValue, props.selected);
  const dot = props.dot ?? props.attention?.[chatKey(props.refValue)] ?? null;
  return (
    <button
      className={`tree-row${active ? ' active' : ''}${props.dim ? ' tree-row-todo' : ''}`}
      onClick={() => props.onSelect(props.refValue)}
    >
      <span
        className={`tree-dot${dot ? ` tree-dot-${dot}` : ''}`}
        title={dot === 'waiting' ? 'Waiting for your answer' : dot === 'new' ? 'New messages' : ''}
      />
      <span className="tree-icon" title={props.title}>
        {props.icon}
      </span>
      <span className="tree-label">{props.label}</span>
      {props.extra && <span className="tree-extra muted">{props.extra}</span>}
    </button>
  );
}

// In its own window the tab has no sidebar, so it shows the tree itself.
export function OwnTree(p: { state: ViewState; select(ref: ChatRef): void; post: Post }) {
  const { snapshot } = p.state;
  return (
    <aside className="column left own-tree">
      <UsageBar usage={snapshot.usage} />
      <ProjectTree
        projects={snapshot.projects}
        selected={p.state.selected}
        attention={snapshot.attention}
        working={Object.keys(snapshot.agents ?? {})}
        post={p.post}
        onSelect={p.select}
      />
    </aside>
  );
}

// An epic: the olive branch from media/icon-epic.svg, painted in the text colour.
export function EpicIcon() {
  return <span className="mask-icon bough" style={maskOf(epic)} role="img" aria-label="epic" />;
}

// The file's shape, filled with the text colour, so it follows the theme. The build puts the
// SVG in as plain text, quotes and all; a raw " would end the CSS url("…") early.
export const maskOf = (url: string) => {
  const css = `url("${url.replace(/"/g, '%22')}")`;
  return { maskImage: css, WebkitMaskImage: css };
};

// An idle ticket: the olive sprig (κλαδί) from media/icon-ticket.svg, in the text colour.
export function TicketIcon() {
  return <span className="mask-icon sprig" style={maskOf(ticket)} role="img" aria-label="idle" />;
}

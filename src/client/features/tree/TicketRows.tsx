import {
  chatKey,
  todoChat,
  type Attention,
  type EpicView,
  type ChatRef,
  type Ticket,
} from '@/shared';
import { IDLE, ticketStatus } from '../../utils/format';
import type { Post } from '../../services/toServer';
import { TicketIcon } from '../../components/icons/TicketIcon';
import { Row } from './TreeRow';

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
      label={ticket.title ?? name ?? ticket.id}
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
      label={ticket.title}
      title={ticket.state === 'waiting' ? 'Not started yet' : ticket.state}
      dim
    />
  );
}

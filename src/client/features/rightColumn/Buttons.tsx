import type { ReactNode } from 'react';
import type { ChatButtons, ChatRef, LineAction, ToServer } from '@/shared';
import type { Post } from '@/client/services/toServer';

// The plain message a press posts. Your press writes your line in the chat from there.
function pressMessage(a: LineAction, ref: ChatRef): ToServer | null {
  const { project } = ref;
  switch (a.kind) {
    case 'start':
      return { type: 'start-ticket', project, ticket: a.value };
    case 'push':
      return { type: 'push', project, ticket: a.value };
    case 'close': {
      // "<ticket>" or "<ticket>:all|none": what happens to the rules its agents learned.
      const [ticket = '', keep] = a.value.split(':');
      if (keep === 'all' || keep === 'none') return { type: 'close-ticket', project, ticket, keep };
      return { type: 'close-ticket', project, ticket };
    }
    case 'cancel':
      return { type: 'cancel-ticket', project, ticket: a.value };
    case 'cut-epic':
      return { type: 'cut-epic', project, slug: a.value };
    case 'approve-epic':
    case 'approve-tickets': {
      // Its value is "<epic>:<plan hash>": the host approves only that plan.
      const [epic = '', plan = ''] = a.value.split(':');
      const approval = a.kind === 'approve-epic' ? 'epic' : 'ticket';
      return { type: 'approve-epic', project, epic, approval, plan };
    }
    case 'open-app':
      return { type: 'open-app', url: a.value };
    case 'open-file':
      return { type: 'open-file', project, path: a.value };
    case 'draw-plan':
      return { type: 'draw-plan', project, ticket: a.value };
    case 'pick-agent':
      return a.value === 'copilot' || a.value === 'claude'
        ? { type: 'pick-agent', agent: a.value }
        : null;
    case 'check-login':
      return { type: 'check-login' };
    case 'answer-ask':
      return {
        type: 'answer-ask',
        project,
        thread: ref.thread,
        change: a.value !== 'no',
        ask: a.value.replace(/^yes:/, ''),
      };
    default:
      return null;
  }
}

interface ButtonsProps {
  shown?: ChatButtons;
  threadRef: ChatRef;
  post: Post;
  // More links for the row under the buttons.
  children?: ReactNode;
}

// What you can do in this chat now, then one small row of links. Never folded.
export function Buttons({ shown, threadRef, post, children }: ButtonsProps) {
  if (!shown && !children) return null;
  const links = shown?.links ?? [];
  const press = (a: LineAction) => {
    const message = pressMessage(a, threadRef);
    if (message) post(message);
  };
  const row = (actions: LineAction[], link: boolean) =>
    actions.map((a) => (
      <button
        key={`${a.kind}:${a.value}`}
        className={link ? 'link' : undefined}
        onClick={() => press(a)}
      >
        {a.label}
      </button>
    ));
  return (
    <section className="facts-section now-top">
      {shown?.says.map((line, i) => (
        <p key={i} className="now-says">
          {line}
        </p>
      ))}
      {shown && shown.buttons.length > 0 && (
        <div className="now-buttons">{row(shown.buttons, false)}</div>
      )}
      {(links.length > 0 || children) && (
        <div className="now-links">
          {row(links, true)}
          {children}
        </div>
      )}
    </section>
  );
}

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
    case 'close':
      return { type: 'close-ticket', project, ticket: a.value };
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
    default:
      return null;
  }
}

interface ButtonsProps {
  shown?: ChatButtons;
  threadRef: ChatRef;
  post: Post;
  // What belongs with them: a ready ticket's test list.
  children?: ReactNode;
}

// The top of the right column: what you can do in this chat now. Never folded.
export function Buttons({ shown, threadRef, post, children }: ButtonsProps) {
  if (!shown && !children) return null;
  const press = (a: LineAction) => {
    const message = pressMessage(a, threadRef);
    if (message) post(message);
  };
  const row = (actions: LineAction[], link: boolean) =>
    actions.map((a) => (
      <button key={a.kind} className={link ? 'link' : undefined} onClick={() => press(a)}>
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
      {shown && shown.links.length > 0 && <div className="now-links">{row(shown.links, true)}</div>}
      {children}
    </section>
  );
}

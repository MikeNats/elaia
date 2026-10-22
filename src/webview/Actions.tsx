import { isLink, type EntryAction, type ThreadRef, type ToHost } from '@/shared';
import type { Post } from './host';

// The workflow tool card and the typed plugin command card. Null: not one of those.
function toolMessage(action: EntryAction, project: string): ToHost | null {
  switch (action.kind) {
    case 'use-tool':
      return { type: 'use-tool', project, tool: action.value };
    case 'pick-tool':
    case 'use-default':
      return { type: action.kind, project };
    case 'run-plugin':
    case 'not-run-plugin':
      return { type: action.kind, project, id: action.value };
    default:
      return null;
  }
}

function act(action: EntryAction, shownIn: ThreadRef, post: Post): void {
  const ref = action.thread ? { ...shownIn, thread: action.thread } : shownIn;
  const tool = toolMessage(action, ref.project);
  if (tool) return post(tool);
  switch (action.kind) {
    case 'reply':
      return post({ type: 'send', ...ref, text: action.value });
    case 'allow':
      return post({ type: 'allow', ...ref, tool: action.value });
    case 'advance':
      return post({ type: 'advance', project: ref.project, ticket: action.value });
    case 'push':
      return post({ type: 'push', project: ref.project, ticket: action.value });
    case 'setup':
      return post({ type: 'setup', project: action.value });
    case 'skip-setup':
      return post({ type: 'skip-setup', project: action.value });
    case 'trust':
      return post({ type: 'trust', project: ref.project, hash: action.value, thread: ref.thread });
    case 'not-trust':
      return post({ type: 'not-trust', project: ref.project, thread: ref.thread });
    case 'terminal':
      return post({
        type: 'terminal',
        project: ref.project,
        ticket: ref.thread,
        command: action.value,
      });
    case 'setup-step': {
      const [step = '', choice = ''] = action.value.split(':');
      return post({ type: 'setup-step', project: ref.project, step, choice });
    }
    case 'tool-answer': {
      const [ask = '', choice = ''] = action.value.split(':');
      return post({ type: 'tool-answer', ...ref, ask, choice });
    }
    case 'approve-epic':
    case 'approve-tickets': {
      const approval = action.kind === 'approve-epic' ? 'epic' : 'ticket';
      return post({ type: 'approve-epic', project: ref.project, epic: action.value, approval });
    }
    case 'merge':
      return post({ type: 'merge', project: ref.project, ticket: action.value });
    case 'close':
      return post({ type: 'close-ticket', project: ref.project, ticket: action.value });
    case 'cancel':
      return post({ type: 'cancel-ticket', project: ref.project, ticket: action.value });
    case 'start':
      return post({ type: 'start-ticket', ...ref, ticket: action.value });
    case 'open':
      return post({ type: 'show-thread', project: ref.project, thread: action.value });
    case 'open-app':
      return post({ type: 'open-app', url: action.value });
    case 'open-file':
      return post({ type: 'open-file', project: ref.project, path: action.value });
  }
}

// The buttons under an entry: answer yes/no, allow a tool, push. `card`: the key of the card
// they are on; a press closes it first, so what the button brings next is not held behind it.
export function Actions({
  actions,
  card,
  threadRef,
  post,
}: {
  actions?: EntryAction[];
  card?: string;
  threadRef: ThreadRef;
  post: Post;
}) {
  if (!actions || actions.length === 0) return null;
  const press = (action: EntryAction) => {
    if (card && !isLink(action)) post({ type: 'card-done', ...threadRef, card });
    act(action, threadRef, post);
  };
  return (
    <div className="entry-actions">
      {actions.map((action) => (
        <button key={`${action.kind}-${action.value}`} onClick={() => press(action)}>
          {action.label}
        </button>
      ))}
    </div>
  );
}

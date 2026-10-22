import type { EntryAction, ToHost } from '@/shared';

// The workflow tool card, the typed plugin command card and Inspect's Try again. Null: none.
export function toolMessage(action: EntryAction, project: string): ToHost | null {
  switch (action.kind) {
    case 'use-tool':
      return { type: 'use-tool', project, tool: action.value };
    case 'pick-tool':
    case 'use-default':
      return { type: action.kind, project };
    case 'run-plugin':
    case 'not-run-plugin':
      return { type: action.kind, project, id: action.value };
    case 'inspect-retry':
      return { type: 'inspect-retry', project, ticket: action.value };
    default:
      return null;
  }
}

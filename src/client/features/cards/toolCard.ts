import type { LineAction, ToHost } from '@/shared';

// The workflow tool card and the typed plugin command card. Null: none.
export function toolMessage(action: LineAction, project: string): ToHost | null {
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

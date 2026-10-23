// Which chat: its project, and its thread name.
export interface ThreadRef {
  project: string;
  thread: string;
}

export const threadKey = (ref: ThreadRef): string => `${ref.project}::${ref.thread}`;

export function sameRef(a: ThreadRef | null, b: ThreadRef | null): boolean {
  return a !== null && b !== null && a.project === b.project && a.thread === b.thread;
}

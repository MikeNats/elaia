// Which chat: its project, and its thread name.
export interface ChatRef {
  project: string;
  thread: string;
}

export const chatKey = (ref: ChatRef): string => `${ref.project}::${ref.thread}`;

export function sameRef(a: ChatRef | null, b: ChatRef | null): boolean {
  return a !== null && b !== null && a.project === b.project && a.thread === b.thread;
}

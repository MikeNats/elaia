import { claudeRunner, type ClaudeReply } from '@/server/services/agents/claude/start/startClaude';
import type { AgentRunner } from '@/server/services/agents/chatAgent';
import type { ChatLine, ChatRef } from '@/shared';
import { eventHandler } from '@/server/services/agents/output/forwardToChat';
import type { CutBy, OpenChats } from '../start/oneClaudePerChat';
import type { AgentEvent, ChatDeps } from '@/server/services/agents/chatAgent';

const HELPER_NEWS = new Set<AgentEvent['kind']>(['agent-start', 'agent-step', 'agent-end']);

// A chat's last turn on its open claude: where its lines go, and how to read them.
interface LastTurn {
  deps: ChatDeps;
  ref: ChatRef;
  folder: string;
  turn: ClaudeReply;
}

interface Reader {
  adapter: AgentRunner;
  events: ReturnType<typeof eventHandler>;
}

export type IdleLines = ReturnType<typeof idleLines>;

// What the chat says when its claude stopped while it worked: never a silent stop.
export const GOES_ON =
  'Claude stopped while it was working. Elaia started it again, and it goes on.';
export const CUT: Record<CutBy, string> = {
  itself: 'Claude stopped while it was working, and could not go on. Send a message to go on.',
  settings: "Claude stopped while it was working, because this chat's settings changed.",
};

const said = (was: LastTurn, kind: ChatLine['kind'], text: string): ChatLine => ({
  at: was.deps.now(),
  kind,
  text,
  shown: true,
  source: 'chat',
});

// Lines an open claude prints with no turn running (a background job ended, say). They are kept
// and shown as the agent's, like a turn's lines, and their tokens count.
export function idleLines(open: OpenChats) {
  const last = new Map<string, LastTurn>();
  // One reader from a first line to its result; the next lines get a new one.
  const reading = new Map<string, Reader>();
  const readerFor = (key: string, was: LastTurn): Reader => {
    const now = reading.get(key);
    if (now) return now;
    const record = (entries: ChatLine[]) => was.deps.addLines(was.ref, entries);
    const handler = { ...was.deps, ref: was.ref, folder: was.folder, record };
    // A background agent goes on after its turn: its steps and its end still reach the screen.
    const agents = (e: AgentEvent) => {
      if (HELPER_NEWS.has(e.kind)) was.deps.agents?.(was.ref, e);
    };
    const made = {
      adapter: claudeRunner(was.turn),
      events: eventHandler({ ...handler, resumed: false, agents }),
    };
    reading.set(key, made);
    return made;
  };
  open.onIdleLine((key, raw) => {
    const was = last.get(key);
    if (!was) return;
    const { adapter, events } = readerFor(key, was);
    const parsed = adapter.parseLine(raw);
    events.handle(parsed);
    if (parsed.some((e) => e.kind === 'done')) reading.delete(key);
  });
  // Its claude went: nothing of its last turn is kept. Cut while it worked: the chat says so.
  open.onGone((key, cut) => {
    const was = last.get(key);
    if (was && cut) was.deps.addLines(was.ref, [said(was, 'error', CUT[cut])]);
    if (was) was.deps.agentsGone?.(was.ref);
    last.delete(key);
    reading.delete(key);
  });
  open.onRestart((key) => {
    const was = last.get(key);
    if (was) was.deps.addLines(was.ref, [said(was, 'progress', GOES_ON)]);
    if (was) was.deps.agentsGone?.(was.ref);
  });
  return {
    // A turn of this chat began on its open claude.
    began(key: string, turn: LastTurn): void {
      last.set(key, turn);
      reading.delete(key);
    },
    // Every chat whose open claude is still there.
    chats: (): ChatRef[] => [...last.values()].map((t) => t.ref),
  };
}

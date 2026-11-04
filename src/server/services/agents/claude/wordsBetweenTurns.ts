import { claudeRunner, type ClaudeReply } from '@/server/services/agents/claude/startClaude';
import type { AgentRunner } from '@/server/services/agents/chatAgent';
import type { ChatLine, ChatRef } from '@/shared';
import { eventHandler } from '@/server/services/agents/forwardToChat';
import type { OpenChats } from './oneClaudePerChat';
import type { ChatDeps } from '@/server/services/agents/chatAgent';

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
    const made = {
      adapter: claudeRunner(was.turn),
      events: eventHandler({ ...handler, resumed: false, agents: () => undefined }),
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
  // Its claude went: nothing of its last turn is kept.
  open.onGone((key) => {
    last.delete(key);
    reading.delete(key);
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

import type { AgentEvent } from '@/server/services/agents/chatAgent';
import { chatKey, type ChatRef } from '@/shared';
import type { Uses } from '@/server/store/inMemory';

// Words come many times a second; the page needs them about ten times a second.
const TYPING_MS = 100;

// The words a chat's agent is typing now. Its whole text line ends them: the chat shows that.
export function noteTyping(app: Uses<'typing' | 'deps'>, ref: ChatRef, e: AgentEvent): void {
  const key = chatKey(ref);
  const { now } = app.typing;
  if (e.kind === 'words') {
    const was = now.get(key)?.typing;
    const same = was !== undefined && was.turn === e.turn;
    const at = same ? was.at : app.deps.now();
    now.set(key, {
      ref,
      typing: { turn: e.turn ?? '', at, text: (same ? was.text : '') + e.text },
    });
  } else if (e.kind === 'text' && now.has(key)) now.delete(key);
  else return;
  sendSoon(app, ref);
}

// The turn ended, or was stopped: no words are being typed.
export function stopTyping(app: Uses<'typing' | 'deps'>, ref: ChatRef): void {
  if (!app.typing.now.delete(chatKey(ref))) return;
  sendSoon(app, ref);
}

function sendSoon(app: Uses<'typing' | 'deps'>, ref: ChatRef): void {
  app.typing.changed.set(chatKey(ref), ref);
  if (app.typing.timer) return;
  app.typing.timer = setTimeout(() => {
    app.typing.timer = null;
    for (const [key, changed] of app.typing.changed) {
      const typing = app.typing.now.get(key)?.typing ?? null;
      app.deps.post({ type: 'typing', ref: changed, typing });
    }
    app.typing.changed.clear();
  }, TYPING_MS);
  app.typing.timer.unref?.();
}

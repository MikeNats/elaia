import type { AppState } from '@/server/store/inMemory';
import type { ChatRef } from '@/shared';
import { addLines, messageOf, note } from '@/server/features/chats/output/chatLines';
import { workflowOf } from '@/server/features/setup/projectTool';
import type { Ask } from '@/server/store/saved/asks';
import { askHash } from '@/server/features/chats/guardrails/tools/askCard';
import { changeSetting } from '@/server/features/settings/changeSetting';

const STALE = 'The setting changed after the card was made. Nothing was written.';
const RULE_STALE = 'The ask changed after the card was made. Nothing was added.';

// STORY: your press on a chat's ask card. Only Change with the card's own hash writes the setting.
export async function answerAsk(
  app: AppState,
  ref: ChatRef,
  change: boolean,
  hash: string,
): Promise<void> {
  // 1. The ask is used once: the card goes.
  const store = app.deps.store;
  const ask = store.asks.get(ref);
  if (!ask) return;
  store.asks.clear(ref);
  // 2. Your press shows in the chat.
  const rule = ask.kind === 'rule';
  const said = change ? (rule ? 'Add rule' : 'Change') : rule ? "Don't add" : 'Keep it';
  addLines(app, ref, [
    { at: app.deps.now(), kind: 'you', text: said, shown: true, source: 'chat' },
  ]);
  // 3. Keep it, or Don't add: nothing changes.
  if (!change) return note(app, ref, 'progress', rule ? 'Not added.' : 'Kept as it was.');
  // 4. Add rule: the tool adds it.
  if (rule) return addRule(app, ref, ask, hash);
  // 5. Change: only when the setting is still what the card showed. Then the tool writes it.
  const setting = store.settings.get(ref.project).find((s) => s.key === ask.key);
  if (!setting || askHash(ask, setting.value) !== hash) return note(app, ref, 'progress', STALE);
  const problem = await changeSetting(app, ref.project, ask.key, ask.value);
  note(
    app,
    ref,
    problem ? 'error' : 'progress',
    problem ?? `${setting.label} is now ${ask.value}.`,
  );
}

// Your Add rule: the tool adds it, unless the card is not the one for this ask.
async function addRule(app: AppState, ref: ChatRef, ask: Ask, hash: string): Promise<void> {
  if (askHash(ask, '') !== hash) return note(app, ref, 'progress', RULE_STALE);
  const result = await workflowOf(app, ref.project)
    .addRule(ref.project, ask.value)
    .catch((err: unknown) => ({ code: 1, stdout: '', stderr: messageOf(err) }));
  if (result.code === 0)
    return note(app, ref, 'progress', 'Rule added. Every agent here follows it now.');
  note(app, ref, 'error', (result.stderr || result.stdout).trim() || 'The rule was not added.');
}

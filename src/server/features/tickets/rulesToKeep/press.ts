import { chatKey, type ChatRef } from '@/shared';
import { ticketOf } from '../../chats/reply/whichAgent';
import { choiceOf, listKey, onAnswers, onRules, readRuleValue, rulesNow } from './card';
import { updateNotebook } from '../notebook';
import { chatLineNow, messageOf, note, addLines, workflowOf } from '../../chats/addLines';
import { refresh } from '../../projects/refresh';
import { trustedNow } from '../../setup/trust/whatCanRun';
import { busyWhy, endNow, guardEnd } from '../close/end';
import type { AppState } from '../../../store/types';

const RULES_CHANGED = 'The rules changed since that card. Here they are again.';
const RULES_UNREAD = 'The rules to keep could not be read. Press Close again.';
const RULES_ELSEWHERE =
  'The rules to keep are answered in your other VS Code window, which keeps this chat. Close it there.';
const NOT_DONE = 'Your Keep or Drop did not go through:';
const NOT_SAVED = 'The rules to keep could not be saved, so the ticket was not closed:';

// The card is the refresh's to make now: no step holds this chat.
function showAgain(app: AppState, ref: ChatRef) {
  app.pressing.delete(chatKey(ref));
  return refresh(app, ref.project);
}

// The rules waiting, into the notebook: the refresh shows their card. False: none (or the plugin
// cannot say), or no trust yet, or the trust list cannot be read: the close then says why.
export async function offerRules(app: AppState, ref: ChatRef): Promise<boolean> {
  // The tool still works on it (no card shows then): its own close says why.
  if (ticketOf(app, ref)?.working) return false;
  if (!(await trustedNow(app, ref.project).catch(() => false))) return false;
  const workflow = workflowOf(app, ref.project);
  const rules = await workflow.rulesToKeep(ref.project, ref.thread).catch(() => []);
  if (rules.length === 0) return false;
  try {
    if (!app.deps.isLeader()) note(app, ref, 'error', RULES_ELSEWHERE);
    else updateNotebook(app, ref, (b) => b && onRules(b, rules, app.deps.now()));
  } catch (err) {
    // A disk that fails: nothing closes. Cleared first, so the card comes back even if this line
    // cannot be written.
    app.pressing.delete(chatKey(ref));
    note(app, ref, 'error', `${NOT_SAVED} ${messageOf(err)}`);
  }
  await showAgain(app, ref);
  return true;
}

// The button you pressed, by its value: its card is closed by now.
const ruleLabel = (app: AppState, ref: ChatRef, value: string) =>
  app.deps.store.threads
    .read(ref)
    .flatMap((e) => e.actions ?? [])
    .findLast((a) => a.kind === 'keep-rules' && a.value === value)?.label ?? 'Keep or Drop';

// A press on the rules card: one more answer, or, once each rule has one, the close.
async function answerRule(app: AppState, ref: ChatRef, value: string): Promise<void> {
  addLines(app, ref, [chatLineNow(app, 'you', ruleLabel(app, ref, value))]);
  const busy = busyWhy(app, ref, 'close') ?? (app.deps.isLeader() ? null : RULES_ELSEWHERE);
  if (busy) {
    note(app, ref, 'error', busy);
    return showAgain(app, ref);
  }
  const book = app.deps.store.notebooks.read(ref);
  const now = book && rulesNow(book);
  const read = readRuleValue(value);
  // A button of an older card: the card that fits now comes instead.
  const fits = now && read && read.list === listKey(now.rules) && read.said.startsWith(now.said);
  if (!now || !read || !fits || read.said.length <= now.said.length) return showAgain(app, ref);
  updateNotebook(app, ref, (b) => b && onAnswers(b, read.said, app.deps.now()));
  if (read.said.length < now.rules.length) return showAgain(app, ref);
  // Each rule has your answer. The tool's list once more: nothing is kept by a guess.
  const workflow = workflowOf(app, ref.project);
  const fresh = await workflow.rulesToKeep(ref.project, ref.thread).catch(() => null);
  if (!fresh) {
    note(app, ref, 'error', RULES_UNREAD);
    return showAgain(app, ref);
  }
  if (fresh.length > 0 && listKey(fresh) !== read.list) {
    note(app, ref, 'progress', RULES_CHANGED);
    updateNotebook(app, ref, (b) => b && onRules(b, fresh, app.deps.now()));
    return showAgain(app, ref);
  }
  await endNow(app, ref, 'close', fresh.length > 0 ? choiceOf(now.rules, read.said) : undefined);
}

// The same, never stuck: a disk or tool failure says why, and the card that fits comes back.
export async function pressRule(app: AppState, ref: ChatRef, value: string): Promise<void> {
  try {
    // Each press may end in the close: it holds the ticket from its busy check on.
    await guardEnd(app, ref, 'close', () => answerRule(app, ref, value));
  } catch (err) {
    // Cleared first: the card can come back even if the line below cannot be written.
    app.pressing.delete(chatKey(ref));
    note(app, ref, 'error', `${NOT_DONE}\n${messageOf(err)}`);
    await refresh(app, ref.project);
  }
}

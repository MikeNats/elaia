import type { ChatRef, Stage, Ticket } from '@/shared';
import { chatReply } from '@/server/features/chats/chatTurn';
import { chatLineNow, messageOf, note, addLines } from '@/server/features/chats/output/chatLines';
import { postScreenState } from '@/server/features/chats/output/screen';
import { workflowOf } from '@/server/features/setup/projectTool';
import { stepKey } from '@/server/features/chats/running/busy';
import { endingWhy } from '@/server/features/chats/guardrails/tools/ticketEnding';
import { ticketOf, type AppState } from '@/server/store/inMemory';
import type { CommandResult } from '@/server/services/workflow/pluginShapes';

const NO_BUILD_WORDS = 'This workflow tool cannot build here. Its plugin may be too old.';

// Stages where a Build has nothing left to do.
const BUILT: ReadonlySet<Stage> = new Set(['ready', 'pushed', 'closed', 'cancelled']);

// Why a Build has nothing to do for this ticket, or null. A started ticket never builds twice: you
// tell its chat to go on, in words.
function nothingToBuild(ticket: Ticket | null, id: string, title: string): string | null {
  if (!ticket) return `"${id}" is not in the ticket list any more.`;
  if (BUILT.has(ticket.stage)) return `"${title}" is built already.`;
  return ticket.started ? `"${title}" has started. Tell this chat to go on.` : null;
}

// STORY: Build a planned ticket. The tool makes its worktree, then the ticket's own chat starts
// the tool's build step. The coder, the review and the test run outside the chat.
export async function startTicket(app: AppState, ref: ChatRef, pressed = false): Promise<void> {
  // 1. A second press while it starts does nothing.
  const key = stepKey(ref.project, ref.thread);
  if (app.starting.has(key)) return;
  // 2. Not while its ticket is closed or cancelled.
  const ending = endingWhy(app, ref);
  if (ending) {
    const title = ticketOf(app, ref)?.title ?? ref.thread;
    if (pressed) addLines(app, ref, [chatLineNow(app, 'you', `Build: ${title}`)]);
    return refuse(app, ref, ending);
  }
  // 3. The chat shows busy while the checks, the worktree and the build turn start.
  app.starting.add(key);
  postScreenState(app);
  try {
    await build(app, ref, pressed);
  } catch (err) {
    refuse(app, ref, messageOf(err));
  } finally {
    app.starting.delete(key);
    postScreenState(app);
  }
  // 4. A refused press too: the buttons that fit now show without waiting for the next refresh.
  await app.hooks.refresh(ref.project);
}

// The checks, then the Build turn. A refusal says why in the ticket's chat.
async function build(app: AppState, ref: ChatRef, pressed: boolean) {
  const { project, thread: id } = ref;
  const workflow = workflowOf(app, project);
  const ticket = ticketOf(app, ref);
  const title = ticket?.title ?? id;
  // 1. Your press shows in the chat.
  if (pressed) addLines(app, ref, [chatLineNow(app, 'you', `Build: ${title}`)]);
  // 2. The checks: something to build, a tool that can run alone, and its build words.
  const nothing = nothingToBuild(ticket, id, title);
  if (nothing) return note(app, ref, 'error', nothing);
  const cannot = await workflow.cannotRunAlone(project);
  if (cannot) return refuse(app, ref, cannot);
  // Asked before the worktree is made: a tool that cannot build here makes none.
  const prompt = await workflow.buildPrompt(project, id);
  if (!prompt) return refuse(app, ref, NO_BUILD_WORDS);
  // 3. The tool makes the worktree.
  if (!(await makeWorktree(app, ref, title))) return;
  postScreenState(app);
  // 4. The ticket's chat starts the tool's build step.
  const turn = chatReply(app, ref, '', prompt, { takesWords: true });
  // Its turn now runs or waits in line, and the busy chat shows it.
  app.starting.delete(stepKey(project, id));
  await turn;
}

// What a command said when it failed: its first lines.
const why = (r: CommandResult) =>
  (r.stderr || r.stdout).trim().split('\n').slice(0, 8).join('\n') || `exit ${r.code}`;

// A Build that could not start says why. Its Build button stays while the ticket needs one.
export function refuse(app: AppState, ref: ChatRef, text: string): void {
  addLines(app, ref, [chatLineNow(app, 'error', text)]);
}

// The tool makes the ticket's worktree. False: it did not, and its chat says why.
export async function makeWorktree(app: AppState, ref: ChatRef, title: string): Promise<boolean> {
  const { project, thread: id } = ref;
  note(app, ref, 'progress', `Making the worktree for "${title}". This can take a minute.`);
  const made = await workflowOf(app, project).startWork(project, id);
  if (made.code !== 0) {
    refuse(app, ref, `The worktree for "${title}" was not made:\n${why(made)}`);
    return false;
  }
  // The chat now runs in the new worktree: read the ticket as the tool has it now.
  await app.hooks.refresh(project);
  if (ticketOf(app, ref)?.started) return true;
  // Still not started: the build would run outside its worktree.
  const text = `The worktree for "${title}" is not ready yet, so the build did not start.`;
  refuse(app, ref, text);
  return false;
}

import path from 'node:path';
import { realpathSync } from 'node:fs';
import * as vscode from 'vscode';
import type { App } from '@/server/app';
import { toggleTerminal } from '@/server/vscode/panels/terminal';
import {
  ToServerSchema,
  type ChatRef,
  type ToServer,
  type ToClient,
  MAIN_CHAT,
  SETTINGS_PAGE,
} from '@/shared';
import { openReview } from '@/server/vscode/git/openDiff';
import { saveChatAgent, saveDebugMode } from '@/server/vscode/start/startCheck';

export interface MessageContext {
  app: App;
  post(message: ToClient): void;
  // Projects were added or removed: the host re-syncs its file watchers.
  projectsChanged(): void;
  // The webview loaded and is listening. A focus asked for before that is sent now.
  ready(): void;
  // Shows this thread in the main panel (opening it if needed); the tree marks it.
  focusThread(ref: ChatRef): void;
  // A page opened a thread: the tree marks it as the open one.
  opened(ref: ChatRef): void;
}

async function route(msg: ToServer, ctx: MessageContext): Promise<void> {
  const { app } = ctx;
  switch (msg.type) {
    case 'ready':
      app.snapshot();
      return ctx.ready();
    case 'add-project':
      return pickProject(ctx);
    case 'remove-project':
      app.removeProject(msg.project);
      return ctx.projectsChanged();
    case 'new-chat':
      if (app.projectPaths().includes(msg.project)) ctx.focusThread(app.newChat(msg.project));
      return;
    case 'delete-chat':
      return app.deleteChat({ project: msg.project, thread: msg.thread });
    case 'rename-chat':
      return app.renameChat({ project: msg.project, thread: msg.thread }, msg.title);
    case 'open-thread':
      ctx.opened({ project: msg.project, thread: msg.thread });
      // The Settings page has no chat: a fresh look at the settings is all it needs.
      if (msg.thread === SETTINGS_PAGE) return app.refresh(msg.project);
      return app.openThread(msg);
    case 'viewing':
      return app.viewing({ project: msg.project, thread: msg.thread }, msg.atBottom);
    case 'show-thread':
      return ctx.focusThread({ project: msg.project, thread: msg.thread });
    case 'send':
      await app.send({ project: msg.project, thread: msg.thread }, msg.text, msg.images ?? []);
      return ctx.projectsChanged();
    case 'stop':
    case 'clear-chat':
    case 'set-model':
    case 'set-effort':
    case 'set-commit':
    case 'commit-now':
    case 'voice-start':
    case 'voice-stop':
    case 'voice-model':
      return boxRoute(msg, app);
    case 'push':
    case 'close-ticket':
    case 'cancel-ticket':
    case 'start-ticket':
    case 'draw-plan':
      return ticketRoute(msg, app);
    case 'cut-epic':
      return app.cutTickets(msg.project, msg.slug);
    case 'approve-epic':
      return app.approveEpic(msg.project, msg.epic, msg.approval, msg.plan);
    case 'drop-files':
      return app.saveInbox(msg.project, msg.files);
    case 'open-diff':
      return openReview(app, { project: msg.project, thread: msg.ticket });
    case 'open-app':
      return void (await vscode.env.openExternal(vscode.Uri.parse(msg.url)));
    case 'open-file':
      return showFile(msg.project, msg.path);
    case 'toggle-terminal':
      await toggleTerminal(msg.project, msg.ownWindow);
      return;
    case 'open-folder':
      return openWorktree(msg.project, msg.ticket, ctx);
    default:
      return settingsRoute(msg, ctx);
  }
}

type BoxMessage = Extract<
  ToServer,
  {
    type:
      | 'stop'
      | 'clear-chat'
      | 'set-model'
      | 'set-effort'
      | 'set-commit'
      | 'commit-now'
      | 'voice-start'
      | 'voice-stop'
      | 'voice-model';
  }
>;

// A chat box's own buttons: Stop, Clear, the bar's picks, Commit all now, and 🎤.
async function boxRoute(msg: BoxMessage, app: MessageContext['app']): Promise<void> {
  const ref = { project: msg.project, thread: msg.thread };
  switch (msg.type) {
    case 'stop':
      return app.stop(ref);
    case 'clear-chat':
      return app.clearChat(ref);
    case 'set-model':
      return app.setModel(ref, msg.model);
    case 'set-effort':
      app.store.efforts.set(ref, msg.effort);
      return app.snapshot();
    case 'set-commit':
      app.store.commits.set(ref, msg.commit);
      return app.snapshot();
    case 'commit-now':
      return app.commitNow(ref);
    case 'voice-start':
      return app.voiceStart(ref);
    case 'voice-stop':
      return app.voiceStop(ref);
    case 'voice-model':
      return app.voiceModel(ref);
  }
}

type TicketMessage = Extract<
  ToServer,
  { type: 'push' | 'close-ticket' | 'cancel-ticket' | 'start-ticket' | 'draw-plan' }
>;

// A ticket's buttons: build, draw its plan, push, close or cancel.
function ticketRoute(msg: TicketMessage, app: MessageContext['app']): Promise<void> {
  const ref = { project: msg.project, thread: msg.ticket };
  switch (msg.type) {
    case 'push':
      return app.push(ref);
    case 'close-ticket':
      return app.closeTicket(ref, msg.keep);
    case 'cancel-ticket':
      return app.cancelTicket(ref);
    case 'start-ticket':
      return app.startTicket(ref);
    case 'draw-plan':
      return app.drawPlan(ref);
  }
}

type SettingsMessage = Extract<
  ToServer,
  {
    type:
      | 'pick-agent'
      | 'check-login'
      | 'set-setting'
      | 'answer-ask'
      | 'open-elaia-settings'
      | 'set-debug-mode';
  }
>;

// Settings: who answers the chats, the tool's settings, and a chat's ask to change one.
async function settingsRoute(msg: SettingsMessage, ctx: MessageContext): Promise<void> {
  const { app } = ctx;
  switch (msg.type) {
    case 'pick-agent':
    case 'check-login':
      return whoAnswers(msg, app);
    case 'set-setting': {
      const problem = await app.changeSetting(msg.project, msg.key, msg.value);
      if (problem) ctx.post({ type: 'error', text: problem });
      return;
    }
    case 'answer-ask':
      return app.answerAsk({ project: msg.project, thread: msg.thread }, msg.change, msg.ask);
    case 'set-debug-mode':
      await saveDebugMode(msg.on);
      return app.snapshot();
    case 'open-elaia-settings':
      return void (await vscode.commands.executeCommand(
        'workbench.action.openSettings',
        '@ext:mtsougkranis.elaia',
      ));
  }
}

// Who answers the chats: your pick, saved in your User settings, or a new look at who is
// logged in (Check again).
async function whoAnswers(
  msg: Extract<ToServer, { type: 'pick-agent' | 'check-login' }>,
  app: App,
): Promise<void> {
  if (msg.type === 'check-login') return app.checkLogins();
  await saveChatAgent(msg.agent);
  app.snapshot();
}

// Every webview message is checked before anything acts on it: its shape and names by the
// schema, its project against the projects you added.
export async function handleMessage(raw: unknown, ctx: MessageContext): Promise<void> {
  const parsed = ToServerSchema.safeParse(raw);
  if (!parsed.success) {
    ctx.post({
      type: 'error',
      text: `Elaia got a message it does not understand: ${parsed.error.message.slice(0, 200)}`,
    });
    return;
  }
  const msg = parsed.data;
  if ('project' in msg && !ctx.app.store.projects.list().some((p) => p.path === msg.project)) {
    ctx.post({ type: 'error', text: `Elaia does not know the project ${msg.project}.` });
    return;
  }
  try {
    await route(msg, ctx);
  } catch (err) {
    ctx.post({ type: 'error', text: err instanceof Error ? err.message : String(err) });
  }
}

export async function pickProject(ctx: MessageContext): Promise<void> {
  const picked = await vscode.window.showOpenDialog({
    canSelectFolders: true,
    canSelectFiles: false,
    canSelectMany: false,
    openLabel: 'Add to Elaia',
  });
  const folder = picked?.[0]?.fsPath;
  if (!folder) return;
  // Its main chat opens at once: what the project still needs is said there.
  const adding = ctx.app.addProject(folder);
  ctx.focusThread({ project: folder, thread: MAIN_CHAT });
  await adding;
  ctx.projectsChanged();
}

export async function showFile(project: string, rel: string): Promise<void> {
  const file = projectFile(project, rel);
  if (file) await vscode.window.showTextDocument(vscode.Uri.file(file), { preview: true });
}

export async function openWorktree(
  project: string,
  ticket: string,
  ctx: MessageContext,
): Promise<void> {
  const worktree = ctx.app.ticket({ project, thread: ticket })?.worktree;
  if (!worktree) {
    ctx.post({ type: 'error', text: `Ticket ${ticket} has no worktree yet.` });
    return;
  }
  await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(worktree), {
    forceNewWindow: true,
  });
}

// A file inside the project folder, or null: a button may open only the project's own files.
export function projectFile(project: string, rel: string): string | null {
  if (path.isAbsolute(rel)) return null;
  try {
    const root = realpathSync(project);
    const full = realpathSync(path.join(root, rel));
    return full.startsWith(root + path.sep) ? full : null;
  } catch {
    return null;
  }
}

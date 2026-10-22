import * as vscode from 'vscode';
import { PROJECT_THREAD, type ToHost } from '@/shared';
import { insideProject } from './insideProject';
import type { MessageContext } from './messages';
import { toggleTerminal } from './terminal';

async function pickProject(ctx: MessageContext): Promise<void> {
  const picked = await vscode.window.showOpenDialog({
    canSelectFolders: true,
    canSelectFiles: false,
    canSelectMany: false,
    openLabel: 'Add to Elaia',
  });
  const folder = picked?.[0]?.fsPath;
  if (!folder) return;
  // Its main chat opens at once: the first card (which workflow?) comes there.
  const adding = ctx.app.addProject(folder);
  ctx.focusThread({ project: folder, thread: PROJECT_THREAD });
  await adding;
  ctx.projectsChanged();
}

// Messages only VS Code itself can answer: pick a folder, open a worktree, save a setting.
// Returns true when the message was one of them.
export async function vscodeAction(msg: ToHost, ctx: MessageContext): Promise<boolean> {
  switch (msg.type) {
    case 'add-project':
      await pickProject(ctx);
      return true;
    case 'open-app':
      await vscode.env.openExternal(vscode.Uri.parse(msg.url));
      return true;
    case 'open-file': {
      const file = insideProject(msg.project, msg.path);
      if (file) await vscode.window.showTextDocument(vscode.Uri.file(file), { preview: true });
      return true;
    }
    case 'set-permissions':
      await vscode.workspace
        .getConfiguration('elaia')
        .update('permissions', msg.mode, vscode.ConfigurationTarget.Global);
      ctx.app.snapshot();
      return true;
    case 'own-window':
      await ctx.ownWindow(msg.on);
      return true;
    case 'toggle-terminal':
      await toggleTerminal(msg.project, msg.ownWindow);
      return true;
    case 'open-folder': {
      const worktree = ctx.app.ticket({ project: msg.project, thread: msg.ticket })?.worktree;
      if (!worktree) {
        ctx.post({ type: 'error', text: `Ticket ${msg.ticket} has no worktree yet.` });
        return true;
      }
      await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(worktree), {
        forceNewWindow: true,
      });
      return true;
    }
    case 'terminal':
      openStep(ctx, msg.project, msg.ticket, msg.command);
      return true;
    default:
      return false;
  }
}

// A terminal in the project with the step's command typed, not run: you read it, then press Enter.
// Only a command that is still one of the ticket's steps now.
function openStep(ctx: MessageContext, project: string, ticket: string, command: string): void {
  const found = ctx.app.ticket({ project, thread: ticket });
  if (!found?.personSteps.some((s) => s.command === command)) {
    ctx.post({ type: 'error', text: 'That step is gone. The ticket moved on.' });
    return;
  }
  const terminal = vscode.window.createTerminal({
    name: `Elaia: ${found.title ?? ticket}`,
    cwd: project,
  });
  terminal.show();
  terminal.sendText(command, false);
}

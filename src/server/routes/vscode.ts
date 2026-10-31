import * as vscode from 'vscode';
import { MAIN_CHAT, type ToHost } from '@/shared';
import { insideProject } from '../vscode/insideProject';
import type { MessageContext } from './fromClient';
import { toggleTerminal } from '../vscode/terminal';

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
  ctx.focusThread({ project: folder, thread: MAIN_CHAT });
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
    default:
      return false;
  }
}

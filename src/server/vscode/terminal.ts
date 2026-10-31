import path from 'node:path';
import * as vscode from 'vscode';

// The Terminal bar's terminal is VS Code's own. In the main window it sits in VS Code's panel,
// right under the Elaia tab, and a click opens or hides the panel. Elaia's own window has no
// panel: there it is a tab under Elaia, and the next click closes it (its shell ends).
let inPanel: vscode.Terminal | null = null;
let inTab: vscode.Terminal | null = null;

// A terminal you closed, or whose shell ended, has an exit status.
const alive = (terminal: vscode.Terminal | null) =>
  terminal?.exitStatus === undefined ? terminal : null;

const create = (project: string | undefined, location?: vscode.TerminalEditorLocationOptions) =>
  vscode.window.createTerminal({
    name: project ? path.basename(project) : 'Elaia',
    cwd: project,
    ...(location && { location }),
  });

export async function toggleTerminal(project: string | undefined, ownWindow: boolean) {
  if (!ownWindow) {
    if (alive(inPanel)) return vscode.commands.executeCommand('workbench.action.togglePanel');
    inPanel = create(project);
    return inPanel.show();
  }
  const open = alive(inTab);
  inTab = null;
  if (open) return open.dispose();
  // The click came from Elaia, so its group is the active one: the new group goes under it.
  await vscode.commands.executeCommand('workbench.action.newGroupBelow');
  inTab = create(project, { viewColumn: vscode.ViewColumn.Active });
  inTab.show();
}

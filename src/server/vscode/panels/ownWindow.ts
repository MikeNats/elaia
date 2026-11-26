import * as vscode from 'vscode';
import type { PanelHost } from './elaiaTab';
import { reloadTrace } from '@/server/vscode/start/reloadTrace';

const MOVE = {
  on: 'workbench.action.moveEditorToNewWindow',
  off: 'workbench.action.restoreEditorsToMainWindow',
};
const OWN_KEY = 'elaia.ownWindow';

// VS Code moves only editor tabs to a new window, so there the Elaia tab shows its own tree, and
// the context key hides Elaia's side bar view in the main window. VS Code brings that window back.
export function ownWindowState(
  context: vscode.ExtensionContext,
  panel: () => PanelHost | null,
  sidebarShowsElaia: () => boolean,
) {
  let own = false;
  const set = async (on: boolean) => {
    reloadTrace(`own-window set ${on}`);
    own = on;
    void context.workspaceState.update(OWN_KEY, on);
    await vscode.commands.executeCommand('setContext', OWN_KEY, on);
  };
  return {
    isOn: () => own,
    restore: () => {
      void set(context.workspaceState.get<boolean>(OWN_KEY) === true);
    },
    closed: () => void set(false),
    // A moved tab loads its page again: tell it where it is.
    tell: () => panel()?.post({ type: 'own-window', on: own }),
    // Looked at first: once the key is set, Elaia's view is hidden and no longer visible.
    move: async (on: boolean) => {
      const now = panel();
      if (!now || on === own) return;
      const closeSidebar = on && sidebarShowsElaia();
      now.reveal();
      await vscode.commands.executeCommand(on ? MOVE.on : MOVE.off);
      await set(on);
      if (closeSidebar) await vscode.commands.executeCommand('workbench.action.closeSidebar');
      panel()?.post({ type: 'own-window', on });
    },
  };
}

// The two icons in the Elaia tab's title bar (package.json shows the one that fits): its own
// window, and back to the main window.
export const windowCommands = (move: (on: boolean) => Promise<void>) => [
  vscode.commands.registerCommand('elaia.openOwnWindow', () => move(true)),
  vscode.commands.registerCommand('elaia.backToMainWindow', () => move(false)),
];

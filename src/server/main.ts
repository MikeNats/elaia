import { windowCommands } from './vscode/panels/ownWindow';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import * as vscode from 'vscode';
import { createApp, type App } from '@/server/app';
import { installCli } from '@/server/services/memory';
import { createStore } from '@/server/store/saved';
import { addCoAuthorHook } from './vscode/git/coAuthorHook';
import { BASE_SCHEME, baseContent } from './vscode/git/oldFiles';
import { followElaiaTab, registerTree } from './vscode/panels/sidebar';
import { createLease, type Lease } from './vscode/lease';
import { PANEL_TYPE } from './vscode/panels/panel';
import { createPanelSlot, type PanelSlot } from './vscode/panels/panelSlot';
import { readSettings } from './vscode/settings';
import { startProblem } from './vscode/windowsCheck';
import { watchForUpdate } from './vscode/updated';
import { createWatchers } from './vscode/watchers';

// A window that does not hold Elaia looks again this often.
const TRY_AGAIN_MS = 60_000;

export interface ElaiaApi {
  // Null in a window that does not hold Elaia: nothing runs there.
  app: App | null;
  isPanelOpen(): boolean;
  // The sidebar tree is on screen (so the left-bar icon looks selected).
  isTreeVisible(): boolean;
}

// Only the window that holds the lease gets here: all that runs and writes starts now.
function startElaia(context: vscode.ExtensionContext, slot: PanelSlot, lease: Lease): App {
  const root = context.globalStorageUri.fsPath;
  // The `elaia` command every agent gets on its PATH. Rewritten each start: the path changes with updates.
  const cli = path.join(context.extensionPath, 'dist', 'elaia-cli.cjs');
  try {
    installCli(root, cli, process.execPath);
  } catch (err) {
    void vscode.window.showWarningMessage(`Elaia: agents cannot search past work: ${String(err)}`);
  }
  const app = createApp({
    store: createStore(root),
    settings: readSettings,
    post: slot.post,
    notify: slot.notify,
    now: () => new Date().toISOString(),
    gitHook: addCoAuthorHook,
  });
  const watchers = createWatchers(app, slot.isOpen);
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(BASE_SCHEME, baseContent(app)),
    watchForUpdate(context),
    { dispose: () => (watchers.dispose(), app.dispose(), lease.release()) },
  );
  slot.bind({ app, projectsChanged: () => watchers.sync() });
  app.load();
  watchers.sync();
  // Plugins start in the background: once they answered, their folders get watchers too.
  void app.refreshAll().then(() => watchers.sync());
  return app;
}

export function activate(context: vscode.ExtensionContext): ElaiaApi {
  const problem = startProblem(context);
  if (problem) return problem;

  mkdirSync(context.globalStorageUri.fsPath, { recursive: true });
  const lease = createLease(context.globalStorageUri.fsPath);
  const slot = createPanelSlot(context);
  const api: ElaiaApi = {
    app: null,
    isPanelOpen: slot.isOpen,
    isTreeVisible: () => slot.tree()?.visible() ?? false,
  };
  const tryStart = () => {
    if (api.app || !lease.take()) return;
    trying.dispose();
    api.app = startElaia(context, slot, lease);
  };
  const timer = setInterval(tryStart, TRY_AGAIN_MS);
  const trying = vscode.Disposable.from(
    { dispose: () => clearInterval(timer) },
    vscode.window.onDidChangeWindowState((state) => state.focused && tryStart()),
  );
  context.subscriptions.push(
    trying,
    vscode.commands.registerCommand('elaia.open', () => (tryStart(), slot.show())),
    ...windowCommands(slot.moveWindow),
    vscode.window.registerWebviewPanelSerializer(PANEL_TYPE, {
      async deserializeWebviewPanel(restored) {
        slot.adopt(restored);
      },
    }),
    // The sidebar tree; opening it opens the panel. It follows the Elaia tab, so the
    // left-bar icon looks selected exactly while Elaia is the tab you are on.
    registerTree(context, slot.treeContext, {
      adopt: slot.adoptTree,
      current: slot.current,
      visible: slot.show,
    }),
    followElaiaTab(slot.tree, slot.isOwnWindow),
  );
  tryStart();
  return api;
}

export function deactivate(): void {
  // Everything is disposed through context.subscriptions.
}

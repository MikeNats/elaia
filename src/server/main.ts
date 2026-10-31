import { windowCommands } from './vscode/panels/ownWindow';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import * as vscode from 'vscode';
import { createApp, type App } from '@/server/app';
import { installCli } from '@/server/services/memory';
import { createStore } from '@/server/store/saved';
import { CHAT_PANEL_TYPE } from './vscode/panels/chatPanels';
import { addCoAuthorHook } from './vscode/git/coAuthorHook';
import { openReview } from './vscode/git/review';
import { BASE_SCHEME, baseContent } from './vscode/git/oldFiles';
import { followElaiaTab, registerTree } from './vscode/panels/sidebar';
import { createLeader } from './vscode/leader';
import { PANEL_TYPE } from './vscode/panels/panel';
import { createPanelSlot } from './vscode/panels/panelSlot';
import { readSettings } from './vscode/settings';
import { startProblem } from './vscode/windowsCheck';
import { watchForUpdate } from './vscode/updated';
import { createWatchers } from './vscode/watchers';

export interface ElaiaApi {
  app: App | null;
  isPanelOpen(): boolean;
  // The sidebar tree is on screen (so the left-bar icon looks selected).
  isTreeVisible(): boolean;
}

export function activate(context: vscode.ExtensionContext): ElaiaApi {
  const problem = startProblem(context);
  if (problem) return problem;

  const root = context.globalStorageUri.fsPath;
  mkdirSync(root, { recursive: true });
  // The `elaia` command every agent gets on its PATH. Rewritten each start: the path changes with updates.
  const cli = path.join(context.extensionPath, 'dist', 'elaia-cli.cjs');
  try {
    installCli(root, cli, process.execPath);
  } catch (err) {
    void vscode.window.showWarningMessage(`Elaia: agents cannot search past work: ${String(err)}`);
  }
  const leader = createLeader(root);
  leader.tick();
  const slot = createPanelSlot(context);
  const app = createApp({
    store: createStore(root),
    settings: readSettings,
    post: slot.post,
    notify: slot.notify,
    isLeader: leader.isLeader,
    now: () => new Date().toISOString(),
    gitHook: addCoAuthorHook,
  });
  const watchers = createWatchers(app, leader.tick, slot.isOpen);
  slot.bind({ app, projectsChanged: () => watchers.sync() });

  context.subscriptions.push(
    vscode.commands.registerCommand('elaia.open', slot.show),
    ...windowCommands(slot.moveWindow),
    vscode.window.registerWebviewPanelSerializer(PANEL_TYPE, {
      async deserializeWebviewPanel(restored) {
        slot.adopt(restored);
      },
    }),
    vscode.window.registerWebviewPanelSerializer(CHAT_PANEL_TYPE, {
      async deserializeWebviewPanel(restored, state) {
        slot.adoptChat(restored, state);
      },
    }),
    vscode.workspace.registerTextDocumentContentProvider(BASE_SCHEME, baseContent(app)),
    // Not in the menu: the same as the "Open diff" link in the right panel's Ticket section.
    vscode.commands.registerCommand('elaia.openReview', (project: string, ticket: string) =>
      openReview(app, { project, thread: ticket }),
    ),
    watchForUpdate(context),
    // The sidebar tree; opening it opens the panel. It follows the Elaia tab, so the
    // left-bar icon looks selected exactly while Elaia is the tab you are on.
    registerTree(context, slot.treeContext, {
      adopt: slot.adoptTree,
      current: slot.current,
      visible: slot.show,
    }),
    followElaiaTab(slot.tree, slot.isOwnWindow),
    { dispose: () => (watchers.dispose(), app.dispose(), leader.release()) },
  );
  app.load();
  watchers.sync();
  // Plugins start in the background: once they answered, their folders get watchers too.
  void app.refreshAll().then(() => watchers.sync());
  return {
    app,
    isPanelOpen: slot.isOpen,
    isTreeVisible: () => slot.tree()?.visible() ?? false,
  };
}

export function deactivate(): void {
  // Everything is disposed through context.subscriptions.
}

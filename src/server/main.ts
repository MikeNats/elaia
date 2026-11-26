// The start: VS Code calls activate(), which builds the panel, files and processes, then createApp.
// Exports: activate, deactivate, ElaiaApi
import { windowCommands } from '@/server/vscode/panels/ownWindow';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import * as vscode from 'vscode';
import { createApp, type App } from './app';
import { installCli } from '@/server/services/memory/installElaiaCommand';
import { createStore } from '@/server/store/saved';
import { addCoAuthorHook } from '@/server/vscode/git/coAuthorHook';
import { BASE_SCHEME, baseContent } from '@/server/vscode/git/openDiff';
import { followElaiaTab, registerTree } from '@/server/vscode/panels/sidebar';
import { createLease, type Lease } from '@/server/vscode/start/lease';
import { reloadTrace } from '@/server/vscode/start/reloadTrace';
import { PANEL_TYPE, createPanelSlot, type PanelSlot } from '@/server/vscode/panels/elaiaTab';
import { readSettings, startProblem } from '@/server/vscode/start/startCheck';
import { findAgents } from '@/server/services/agents/start/findAgents';
import { loggedIn } from '@/server/services/agents/start/loginCheck';
import {
  readCopilotChoices,
  type CopilotChoices,
} from '@/server/services/agents/acp/start/copilotChoices';
import { watchForUpdate } from '@/server/vscode/start/reloadAfterUpdate';
import { createWatchers } from '@/server/vscode/start/watchers';
import { lockAlso } from '@/server/vscode/guardrails/tools/lockAlso';

// A window that does not hold Elaia looks again this often.
const TRY_AGAIN_MS = 60_000;

export interface ElaiaApi {
  // Null in a window that does not hold Elaia: nothing runs there.
  app: App | null;
  isPanelOpen(): boolean;
  // The sidebar tree is on screen (so the left-bar icon looks selected).
  isTreeVisible(): boolean;
}

// Copilot's model and effort lists, read once per command: its help takes about half a second.
const choices = new Map<string, CopilotChoices>();
function copilotChoices(): CopilotChoices {
  const bin = readSettings().copilotPath ?? 'copilot';
  const known = choices.get(bin) ?? readCopilotChoices(bin);
  choices.set(bin, known);
  return known;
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
    agents: () => findAgents(readSettings()),
    copilotChoices,
    loggedIn: (agent) => loggedIn(agent, readSettings()),
    lockAlso: lockAlso(context),
  });
  const watchers = createWatchers(app, slot.isOpen);
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(BASE_SCHEME, baseContent(app)),
    watchForUpdate(context),
    {
      dispose: () => (reloadTrace('dispose'), watchers.dispose(), app.dispose(), lease.release()),
    },
  );
  slot.bind({ app, projectsChanged: () => watchers.sync() });
  app.load();
  watchers.sync();
  // Plugins start in the background: once they answered, their folders get watchers too.
  void app.refreshAll().then(() => watchers.sync());
  // In the background too: until it answers, every agent found counts as logged in.
  void app.checkLogins();
  return app;
}

export function activate(context: vscode.ExtensionContext): ElaiaApi {
  reloadTrace('activate');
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
    if (api.app) return;
    const took = lease.take();
    reloadTrace(`tryStart lease=${took}`);
    if (!took) return;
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
    // The sidebar tree; opening it opens the panel. When Elaia comes on screen, the tree comes too.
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

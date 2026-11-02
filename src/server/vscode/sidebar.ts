import * as vscode from 'vscode';
import type { ChatRef, ToClient } from '@/shared';
import { handleMessage, type MessageContext } from '@/server/routes/fromClient';
import { PANEL_TYPE, setPage } from './elaiaTab';

export const LAUNCHER_VIEW = 'elaia.launcher';

export interface TreeHost {
  post(message: ToClient): void;
  visible(): boolean;
  // Elaia started in this window: the real tree takes the place of the one line.
  load(): void;
}

// Elaia's sidebar: the tree of projects, epics and tickets. Opening it opens the Elaia panel.
// Kept alive while hidden: it opens and closes with the Elaia tab.
export function registerTree(
  context: vscode.ExtensionContext,
  ctx: () => Omit<MessageContext, 'post' | 'ready'> | null,
  hooks: { adopt(tree: TreeHost | null): void; current(): ChatRef | null; visible(): void },
): vscode.Disposable {
  return vscode.window.registerWebviewViewProvider(
    LAUNCHER_VIEW,
    {
      resolveWebviewView(view) {
        const load = () => setPage(context, view.webview, ctx() !== null, { tree: true });
        load();
        const post = (message: ToClient) => void view.webview.postMessage(message);
        // When the tree loads, it marks the thread the panel shows.
        const ready = () => {
          const ref = hooks.current();
          if (ref) post({ type: 'focus', ref });
        };
        view.webview.onDidReceiveMessage((raw) => {
          const wired = ctx();
          if (wired) void handleMessage(raw, { ...wired, post, ready });
        });
        hooks.adopt({ post, visible: () => view.visible, load });
        view.onDidDispose(() => hooks.adopt(null));
        if (view.visible) hooks.visible();
        view.onDidChangeVisibility(() => {
          if (view.visible) hooks.visible();
        });
      },
    },
    { webviewOptions: { retainContextWhenHidden: true } },
  );
}

const onElaiaTab = () => {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  return input instanceof vscode.TabInputWebview && input.viewType.endsWith(PANEL_TYPE);
};

// VS Code shows the left-bar icon as selected only while its sidebar is open. So the sidebar
// follows the Elaia tab: open while that tab is active, closed when you go to another tab.
export function followElaiaTab(
  tree: () => TreeHost | null,
  ownWindow: () => boolean,
): vscode.Disposable {
  let timer: NodeJS.Timeout | undefined;
  const check = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      // In its own window the tab has its own tree; the main window's sidebar is yours.
      if (ownWindow()) return;
      const open = tree()?.visible() ?? false;
      const run = (command: string) => void vscode.commands.executeCommand(command);
      if (onElaiaTab() && !open) run('workbench.view.extension.elaia');
      else if (!onElaiaTab() && open) run('workbench.action.closeSidebar');
    }, 80);
  };
  const { tabGroups } = vscode.window;
  return vscode.Disposable.from(
    tabGroups.onDidChangeTabs(check),
    tabGroups.onDidChangeTabGroups(check),
    { dispose: () => clearTimeout(timer) },
  );
}

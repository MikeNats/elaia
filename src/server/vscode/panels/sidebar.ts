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

// Each tab group shows its own active tab, so Elaia beside another tab is still on screen.
const elaiaOnScreen = () =>
  vscode.window.tabGroups.all.some(({ activeTab }) => {
    const input = activeTab?.input;
    return input instanceof vscode.TabInputWebview && input.viewType.endsWith(PANEL_TYPE);
  });

// When Elaia comes on screen, its tree comes too. Nothing else moves the sidebar: it never closes by
// itself, and a panel you pick while Elaia shows stays until Elaia next comes on screen.
export function followElaiaTab(
  tree: () => TreeHost | null,
  ownWindow: () => boolean,
): vscode.Disposable {
  let timer: NodeJS.Timeout | undefined;
  let wasOnScreen = false;
  const check = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      // In its own window the tab has its own tree; the main window's sidebar is yours.
      if (ownWindow()) return;
      const showing = elaiaOnScreen();
      if (showing && !wasOnScreen && !tree()?.visible())
        void vscode.commands.executeCommand('workbench.view.extension.elaia');
      wasOnScreen = showing;
    }, 80);
  };
  const { tabGroups } = vscode.window;
  return vscode.Disposable.from(
    tabGroups.onDidChangeTabs(check),
    tabGroups.onDidChangeTabGroups(check),
    { dispose: () => clearTimeout(timer) },
  );
}

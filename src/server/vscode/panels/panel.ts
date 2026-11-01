import * as vscode from 'vscode';
import type { ToWebview } from '@/shared';
import { buildHtml, elsewhereHtml, makeNonce } from './html';
import { handleMessage, type MessageContext } from '../../routes/fromClient';

export const PANEL_TYPE = 'elaia.panel';

// What a page talks to. Null in a window that does not hold Elaia.
type PageWiring = () => Omit<MessageContext, 'post'> | null;

export interface PanelHost {
  post(message: ToWebview): void;
  reveal(): void;
  // On screen now. A hidden panel's page is gone; showing it loads the page again.
  visible(): boolean;
  // Elaia started in this window: the real page takes the place of the one line.
  load(): void;
}

function webviewRoot(context: vscode.ExtensionContext) {
  return vscode.Uri.joinPath(context.extensionUri, 'dist', 'webview');
}

// Your photos, saved in Elaia's store: the page may show them.
const uploadsRoot = (context: vscode.ExtensionContext) =>
  vscode.Uri.joinPath(context.globalStorageUri, 'uploads');

export function options(context: vscode.ExtensionContext): vscode.WebviewOptions {
  return { enableScripts: true, localResourceRoots: [webviewRoot(context), uploadsRoot(context)] };
}

// Opens a new panel in the main editor area. The tree sits in the sidebar next to it.
export function createPanel(
  context: vscode.ExtensionContext,
  ctx: PageWiring,
  onClose: () => void,
): PanelHost {
  const panel = vscode.window.createWebviewPanel(PANEL_TYPE, 'Elaia', vscode.ViewColumn.One, {
    ...options(context),
    retainContextWhenHidden: false,
  });
  return adoptPanel(context, panel, ctx, onClose);
}

// Our page in any webview: the main panel or the sidebar tree. `running`: this window holds Elaia.
export function setPage(
  context: vscode.ExtensionContext,
  webview: vscode.Webview,
  running: boolean,
  mode: { tree?: boolean } = {},
): void {
  webview.options = options(context);
  if (!running) {
    webview.html = elsewhereHtml();
    return;
  }
  const root = webviewRoot(context);
  webview.html = buildHtml({
    scriptUri: webview.asWebviewUri(vscode.Uri.joinPath(root, 'main.js')).toString(),
    styleUri: webview.asWebviewUri(vscode.Uri.joinPath(root, 'main.css')).toString(),
    cspSource: webview.cspSource,
    nonce: makeNonce(),
    uploadsUri: webview.asWebviewUri(uploadsRoot(context)).toString(),
    ...mode,
  });
}

// Wires a panel up. Also used when VS Code restores a panel after a reload.
export function adoptPanel(
  context: vscode.ExtensionContext,
  panel: vscode.WebviewPanel,
  ctx: PageWiring,
  onClose: () => void,
): PanelHost {
  // The tab icon. VS Code picks the file that matches the theme.
  panel.iconPath = {
    light: vscode.Uri.joinPath(context.extensionUri, 'media', 'logo-light-theme.svg'),
    dark: vscode.Uri.joinPath(context.extensionUri, 'media', 'logo-dark-theme.svg'),
  };
  const { webview } = panel;
  const load = () => setPage(context, webview, ctx() !== null);
  load();
  const post = (message: ToWebview) => void webview.postMessage(message);
  const listener = webview.onDidReceiveMessage((raw) => {
    const wired = ctx();
    if (wired) void handleMessage(raw, { ...wired, post });
  });
  panel.onDidChangeViewState(() => {
    if (!panel.visible) ctx()?.app.viewing(null, false);
  });
  panel.onDidDispose(() => {
    listener.dispose();
    ctx()?.app.viewing(null, false);
    onClose();
  });
  return { post, reveal: () => panel.reveal(), visible: () => panel.visible, load };
}

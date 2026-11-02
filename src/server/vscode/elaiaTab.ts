import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import type { ToClient, ChatRef } from '@/shared';
import { handleMessage, type MessageContext } from '@/server/routes/fromClient';
import type { TreeHost } from './sidebar';
import { ownWindowState } from './ownWindow';

export const PANEL_TYPE = 'elaia.panel';

// What a page talks to. Null in a window that does not hold Elaia.
type PageWiring = () => Omit<MessageContext, 'post'> | null;

export interface PanelHost {
  post(message: ToClient): void;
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
  const post = (message: ToClient) => void webview.postMessage(message);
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

type Wiring = Omit<MessageContext, 'post' | 'ready' | 'focusThread' | 'opened'>;

// The sidebar tree, and the thread it marks as the one the panel shows.
function treeLink() {
  let tree: TreeHost | null = null;
  let current: ChatRef | null = null;
  return {
    adopt: (t: TreeHost | null) => {
      tree = t;
    },
    get: () => tree,
    load: () => tree?.load(),
    visible: () => tree?.visible() ?? false,
    current: () => current,
    opened: (ref: ChatRef) => {
      current = ref;
      tree?.post({ type: 'focus', ref });
    },
    post: (message: ToClient) => tree?.post(message),
  };
}

// A VS Code notification with an Open button that shows the thread.
const notifier = (focus: (ref: ChatRef) => void) => (text: string, ref: ChatRef) => {
  void vscode.window.showInformationMessage(`Elaia — ${text}`, 'Open').then((choice) => {
    if (choice === 'Open') focus(ref);
  });
};

// The main Elaia panel (if open) and the sidebar tree. Every update goes to both. A thread to
// focus waits for the main panel's ready only while its page is loading.
export function createPanelSlot(context: vscode.ExtensionContext) {
  let panel: PanelHost | null = null;
  const queue = focusQueue((ref) => panel?.post({ type: 'focus', ref }));
  const tree = treeLink();
  let wiring: Wiring | null = null;
  const own = ownWindowState(context, () => panel, tree.visible);
  const closed = () => {
    panel = null;
    queue.reset();
    own.closed();
  };
  const ready = () => {
    queue.ready();
    own.tell();
  };
  const show = () => {
    panel ??= createPanel(context, ctx, closed);
    panel.reveal();
  };
  const focus = (ref: ChatRef) => {
    const visible = panel?.visible() ?? false;
    show();
    queue.focus(ref, visible);
    tree.opened(ref);
  };
  const extra = () => ({ focusThread: focus, opened: tree.opened });
  // Null until `bind`: this window does not hold Elaia, so its pages show one line.
  const ctx = () => (wiring ? { ...wiring, ready, ...extra() } : null);
  return {
    bind: (w: Wiring) => {
      wiring = w;
      panel?.load();
      tree.load();
    },
    show,
    // The window icons in the Elaia tab's title bar: its own window (the panel opens if
    // needed, then moves), or back to the main window.
    moveWindow: async (on: boolean) => {
      if (on) show();
      await own.move(on);
    },
    treeContext: () => (wiring ? { ...wiring, ...extra() } : null),
    adoptTree: tree.adopt,
    tree: tree.get,
    current: tree.current,
    adopt: (restored: vscode.WebviewPanel) => {
      own.restore();
      panel = adoptPanel(context, restored, ctx, closed);
    },
    post: (message: ToClient) => [panel, tree].forEach((to) => to?.post(message)),
    isOpen: () => panel !== null,
    isOwnWindow: own.isOn,
    notify: notifier(focus),
  };
}

export type PanelSlot = ReturnType<typeof createPanelSlot>;

export const makeNonce = () => randomBytes(16).toString('base64url');

// The page shell. Only our own bundle may run: a nonce for the script, no inline anything.
export function buildHtml(o: {
  scriptUri: string;
  styleUri: string;
  cspSource: string;
  nonce: string;
  // Set for the sidebar: the page shows only the tree.
  tree?: boolean;
  // The store's uploads folder as a webview link: your photos in the chat come from there.
  uploadsUri?: string;
}): string {
  const mode = o.tree ? ' data-mode="tree"' : '';
  const uploads = o.uploadsUri ? ` data-uploads="${escapeAttr(o.uploadsUri)}"` : '';
  const csp = [
    "default-src 'none'",
    `img-src ${o.cspSource} data:`,
    `style-src ${o.cspSource}`,
    `font-src ${o.cspSource}`,
    `script-src 'nonce-${o.nonce}'`,
  ].join('; ');
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="${csp}" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="stylesheet" href="${o.styleUri}" />
    <title>Elaia</title>
  </head>
  <body>
    <div id="root"${mode}${uploads}></div>
    <script nonce="${o.nonce}" src="${o.scriptUri}"></script>
  </body>
</html>`;
}

export const ELSEWHERE = 'Elaia is open in another window.';

// A window that does not hold Elaia: one line, and nothing that runs.
export const elsewhereHtml = () => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'" />
    <title>Elaia</title>
  </head>
  <body>
    <p>${ELSEWHERE}</p>
  </body>
</html>`;

function escapeAttr(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

// A message sent before a page says `ready` is lost, and a new or hidden panel loads its page
// again. So a focus waits for `ready` only then; a later tab switch never jumps back to it.
export function focusQueue(send: (ref: ChatRef) => void) {
  let pending: ChatRef | null = null;
  let loaded = false;
  return {
    focus: (ref: ChatRef, visible: boolean) => {
      pending = loaded && visible ? null : ref;
      send(ref);
    },
    ready: () => {
      loaded = true;
      if (pending) send(pending);
      pending = null;
    },
    // The panel closed: the next one starts loading from nothing.
    reset: () => {
      loaded = false;
      pending = null;
    },
  };
}

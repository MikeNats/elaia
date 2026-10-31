import * as vscode from 'vscode';
import type { ChatRef, ToWebview } from '@/shared';
import { createChatPanels } from './chatPanels';
import { focusQueue } from './focusQueue';
import type { TreeHost } from './sidebar';
import type { MessageContext } from '../../routes/fromClient';
import { ownWindowState } from './ownWindow';
import { adoptPanel, createPanel, type PanelHost } from './panel';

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
    visible: () => tree?.visible() ?? false,
    current: () => current,
    opened: (ref: ChatRef) => {
      current = ref;
      tree?.post({ type: 'focus', ref });
    },
    post: (message: ToWebview) => tree?.post(message),
  };
}

// A VS Code notification with an Open button that shows the thread.
const notifier = (focus: (ref: ChatRef) => void) => (text: string, ref: ChatRef) => {
  void vscode.window.showInformationMessage(`Elaia — ${text}`, 'Open').then((choice) => {
    if (choice === 'Open') focus(ref);
  });
};

// The main Elaia panel (if open), the ticket chat panels and the sidebar tree. Every update
// goes to all of them. A thread to focus waits for the main panel's ready only while its
// page is loading.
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
  const base = () => {
    if (!wiring) throw new Error('Elaia is still starting. Try again in a moment.');
    return wiring;
  };
  const show = () => {
    panel ??= createPanel(context, ctx(), closed);
    panel.reveal();
  };
  const focus = (ref: ChatRef) => {
    const visible = panel?.visible() ?? false;
    show();
    queue.focus(ref, visible);
    tree.opened(ref);
  };
  const extra = () => ({ focusThread: focus, opened: tree.opened });
  const chats = createChatPanels(context, () => ({
    ...base(),
    ready: () => undefined,
    ...extra(),
  }));
  const ctx = () => ({ ...base(), ready, ...extra() });
  return {
    bind: (w: Wiring) => {
      wiring = w;
    },
    show,
    // The window icons in the Elaia tab's title bar: its own window (the panel opens if
    // needed, then moves), or back to the main window.
    moveWindow: async (on: boolean) => {
      if (on) show();
      await own.move(on);
    },
    treeContext: () => ({ ...base(), ...extra() }),
    adoptTree: tree.adopt,
    tree: tree.get,
    current: tree.current,
    adopt: (restored: vscode.WebviewPanel) => {
      own.restore();
      panel = adoptPanel(context, restored, ctx(), closed);
    },
    adoptChat: (restored: vscode.WebviewPanel, state: unknown) => chats.adopt(restored, state),
    post: (message: ToWebview) => [panel, chats, tree].forEach((to) => to?.post(message)),
    isOpen: () => panel !== null,
    isOwnWindow: own.isOn,
    notify: notifier(focus),
  };
}

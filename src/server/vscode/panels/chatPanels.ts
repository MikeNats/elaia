import type * as vscode from 'vscode';
import { chatKey, type ChatRef, type ToWebview } from '@/shared';
import type { MessageContext } from '../../routes/fromClient';
import { adoptPanel, type PanelHost } from './panel';

export const CHAT_PANEL_TYPE = 'elaia.ticketChat';

// A small chat panel with one ticket's thread. Elaia opens none now; it only takes back the
// ones VS Code restores after a reload.
export function createChatPanels(
  context: vscode.ExtensionContext,
  ctx: () => Omit<MessageContext, 'post'>,
) {
  const open = new Map<string, PanelHost>();
  const add = (panel: vscode.WebviewPanel, ref: ChatRef) => {
    const key = chatKey(ref);
    open.set(
      key,
      adoptPanel(context, panel, ctx(), () => open.delete(key), ref),
    );
  };
  return {
    // After a reload VS Code hands the panel back with the state its page saved.
    adopt(panel: vscode.WebviewPanel, state: unknown): void {
      const ref = (state as { selected?: ChatRef } | undefined)?.selected;
      if (ref) add(panel, ref);
      else panel.dispose();
    },
    post(message: ToWebview): void {
      for (const panel of open.values()) panel.post(message);
    },
  };
}

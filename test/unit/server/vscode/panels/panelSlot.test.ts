import type * as vscode from 'vscode';
import { describe, expect, it, vi } from 'vitest';
import type { ToClient } from '@/shared';

// The fake panel's page: what it was sent, whether it is on screen, and who hears what it says.
const page = vi.hoisted(() => ({
  sent: [] as unknown[],
  visible: true,
  says: null as ((message: unknown) => void) | null,
}));

vi.mock('vscode', () => {
  const none = () => ({ dispose: () => undefined });
  return {
    ViewColumn: { One: 1 },
    Uri: { joinPath: () => ({ toString: () => 'uri' }) },
    commands: { executeCommand: async () => undefined },
    window: {
      createWebviewPanel: () => ({
        get visible() {
          return page.visible;
        },
        reveal: () => undefined,
        onDidChangeViewState: none,
        onDidDispose: none,
        webview: {
          asWebviewUri: (uri: unknown) => uri,
          postMessage: async (message: unknown) => page.sent.push(message),
          onDidReceiveMessage: (listener: (message: unknown) => void) => {
            page.says = listener;
            return none();
          },
        },
      }),
    },
  };
});

import { createPanelSlot } from '@/server/vscode/panels/elaiaTab';

const A = { project: '/repo', thread: 'A' };

// Opens the main panel. The page says it is ready; the tree asks for a thread.
function openPanel() {
  page.sent = [];
  page.visible = true;
  page.says = null;
  const context = {
    extensionUri: {},
    globalStorageUri: {},
    workspaceState: { get: () => undefined, update: async () => undefined },
  } as unknown as vscode.ExtensionContext;
  const slot = createPanelSlot(context);
  const app = { snapshot: () => undefined } as never;
  slot.bind({ app, projectsChanged: () => undefined });
  slot.show();
  const asked = slot.treeContext();
  if (!asked) throw new Error('the slot was not bound');
  return { ready: () => page.says?.({ type: 'ready' }), focusThread: asked.focusThread };
}

const focusSent = () => page.sent.filter((m) => (m as ToClient).type === 'focus');

describe('panel slot focus', () => {
  it('does not jump back to an old thread after a tab switch', () => {
    const ctx = openPanel();
    ctx.ready();
    ctx.focusThread(A);
    // You open B in the panel, switch tabs and come back: the page loads and says ready.
    ctx.ready();
    expect(focusSent()).toEqual([{ type: 'focus', ref: A }]);
  });

  it('shows a thread asked for while the panel is hidden once it loads', () => {
    const ctx = openPanel();
    ctx.ready();
    page.visible = false;
    ctx.focusThread(A);
    ctx.ready();
    expect(focusSent()).toEqual([
      { type: 'focus', ref: A },
      { type: 'focus', ref: A },
    ]);
  });
});

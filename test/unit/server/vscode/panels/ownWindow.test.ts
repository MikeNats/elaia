import { readFileSync } from 'node:fs';
import type * as vscode from 'vscode';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ToWebview } from '@/shared';

// One list for everything that happens, in order: VS Code commands and the panel's reveal.
const { done } = vi.hoisted(() => ({ done: [] as unknown[][] }));
vi.mock('vscode', () => ({
  commands: {
    executeCommand: async (...args: unknown[]) => {
      done.push(args);
    },
  },
}));

import { ownWindowState } from '@/server/vscode/panels/ownWindow';

let saved: boolean | undefined;
let sidebarShowsElaia: boolean;
let posted: ToWebview[];
const context = {
  workspaceState: {
    get: () => saved,
    update: async (_key: string, value: boolean) => {
      saved = value;
    },
  },
} as unknown as vscode.ExtensionContext;
const panel = {
  post: (m: ToWebview) => posted.push(m),
  reveal: () => done.push(['reveal']),
  visible: () => true,
  load: () => undefined,
};
const own = () =>
  ownWindowState(
    context,
    () => panel,
    () => sidebarShowsElaia,
  );

beforeEach(() => {
  done.length = 0;
  saved = undefined;
  sidebarShowsElaia = true;
  posted = [];
});

describe('own window', () => {
  it('moves the panel, sets the key, then closes the side bar that showed Elaia', async () => {
    const state = own();
    await state.move(true);
    expect(done).toEqual([
      ['reveal'],
      ['workbench.action.moveEditorToNewWindow'],
      ['setContext', 'elaia.ownWindow', true],
      ['workbench.action.closeSidebar'],
    ]);
    expect(state.isOn()).toBe(true);
    expect(posted).toEqual([{ type: 'own-window', on: true }]);
  });

  it('leaves a side bar alone that shows something else', async () => {
    sidebarShowsElaia = false;
    await own().move(true);
    expect(done.map((d) => d[0])).not.toContain('workbench.action.closeSidebar');
    expect(done).toContainEqual(['setContext', 'elaia.ownWindow', true]);
  });

  it('clears the key when the panel closes', async () => {
    const state = own();
    await state.move(true);
    done.length = 0;
    state.closed();
    await vi.waitFor(() => expect(done).toEqual([['setContext', 'elaia.ownWindow', false]]));
    expect(state.isOn()).toBe(false);
  });

  it('back to the main window clears the key too', async () => {
    const state = own();
    await state.move(true);
    done.length = 0;
    await state.move(false);
    expect(done).toEqual([
      ['reveal'],
      ['workbench.action.restoreEditorsToMainWindow'],
      ['setContext', 'elaia.ownWindow', false],
    ]);
  });

  it('a panel VS Code brings back in its own window sets the key again', async () => {
    saved = true;
    const state = own();
    state.restore();
    await vi.waitFor(() => expect(done).toEqual([['setContext', 'elaia.ownWindow', true]]));
    expect(state.isOn()).toBe(true);
  });
});

describe('package.json', () => {
  const pkg = JSON.parse(
    readFileSync(new URL('../../../../../package.json', import.meta.url), 'utf8'),
  );

  it('has the command Elaia: Open in Own Window', () => {
    expect(pkg.contributes.commands).toContainEqual({
      command: 'elaia.openOwnWindow',
      title: 'Elaia: Open in Own Window',
      icon: '$(multiple-windows)',
    });
  });

  it("hides Elaia's side bar view while the panel has its own window", () => {
    const view = pkg.contributes.views.elaia.find((v: { id: string }) => v.id === 'elaia.launcher');
    expect(view.when).toBe('!elaia.ownWindow');
  });
});

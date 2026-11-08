import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type * as vscode from 'vscode';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// What the fake VS Code holds, and every way Elaia could start a process or watch a folder.
const fake = vi.hoisted(() => ({
  commands: new Map<string, () => unknown>(),
  focus: new Set<(state: { focused: boolean }) => void>(),
  panels: [] as { webview: { html: string } }[],
  provider: null as null | { resolveWebviewView(view: unknown): void },
  serializer: null as null | { deserializeWebviewPanel(panel: unknown): Promise<void> },
  spawn: vi.fn(),
  execFile: vi.fn(),
  watch: vi.fn(() => ({ on: () => undefined, close: () => undefined })),
}));

vi.mock('vscode', () => {
  const none = () => ({ dispose: () => undefined });
  const page = () => ({
    html: '',
    options: {},
    cspSource: 'csp',
    asWebviewUri: (uri: unknown) => uri,
    onDidReceiveMessage: none,
    postMessage: async () => true,
  });
  const panel = () => ({
    webview: page(),
    visible: true,
    reveal: () => undefined,
    onDidChangeViewState: none,
    onDidDispose: none,
  });
  return {
    ViewColumn: { One: 1 },
    ExtensionMode: { Production: 1, Development: 2, Test: 3 },
    TabInputWebview: class {},
    Uri: {
      joinPath: (base: { fsPath: string }, ...parts: string[]) => {
        const fsPath = path.join(base.fsPath, ...parts);
        return { fsPath, toString: () => fsPath };
      },
    },
    Disposable: {
      from: (...all: { dispose(): void }[]) => ({ dispose: () => all.forEach((d) => d.dispose()) }),
    },
    commands: {
      registerCommand: (id: string, run: () => unknown) => {
        fake.commands.set(id, run);
        return none();
      },
      executeCommand: async () => undefined,
    },
    workspace: {
      getConfiguration: () => ({
        inspect: (key: string) =>
          ({
            plugins: { defaultValue: [] },
            claudePath: { defaultValue: 'claude' },
            allowedTools: { defaultValue: [] },
          })[key],
      }),
      registerTextDocumentContentProvider: none,
    },
    window: {
      tabGroups: { onDidChangeTabs: none, onDidChangeTabGroups: none, activeTabGroup: {} },
      showWarningMessage: async () => undefined,
      onDidChangeWindowState: (listener: (state: { focused: boolean }) => void) => {
        fake.focus.add(listener);
        return { dispose: () => fake.focus.delete(listener) };
      },
      createWebviewPanel: () => {
        const made = panel();
        fake.panels.push(made);
        return made;
      },
      registerWebviewPanelSerializer: (_type: string, serializer: typeof fake.serializer) => {
        fake.serializer = serializer;
        return none();
      },
      registerWebviewViewProvider: (_id: string, provider: typeof fake.provider) => {
        fake.provider = provider;
        return none();
      },
    },
  };
});
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  spawn: fake.spawn,
  execFile: fake.execFile,
}));
vi.mock('node:fs', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  watch: fake.watch,
}));

import { activate } from '@/server/main';

const LINE = '<p>Elaia is open in another window.</p>';
const PROJECT = '/repos/shop';
let root: string;
let context: vscode.ExtensionContext;

const lease = () => path.join(root, 'lease');
// Another window, alive: the process that started the tests.
const holdByLiveWindow = () => {
  mkdirSync(lease(), { recursive: true });
  writeFileSync(path.join(lease(), `holder-${process.ppid}`), '');
};
const liveWindowCloses = () =>
  renameSync(path.join(lease(), `holder-${process.ppid}`), path.join(lease(), 'free'));
const tokens = () => readdirSync(lease());
// Every file and folder in the store, and the one file the test saved there.
const storeNow = () => ({
  names: readdirSync(root, { recursive: true }).map(String).sort(),
  projects: readFileSync(path.join(root, 'projects.json'), 'utf8'),
});
const focusWindow = () => [...fake.focus].forEach((listener) => listener({ focused: true }));
const openSidebar = () => {
  const view = {
    webview: {
      html: '',
      options: {},
      cspSource: 'csp',
      asWebviewUri: (uri: unknown) => uri,
      onDidReceiveMessage: () => ({ dispose: () => undefined }),
      postMessage: async () => true,
    },
    visible: false,
    onDidDispose: () => ({ dispose: () => undefined }),
    onDidChangeVisibility: () => ({ dispose: () => undefined }),
  };
  fake.provider?.resolveWebviewView(view);
  return view;
};
const dispose = () => {
  for (const d of context.subscriptions) d.dispose();
  context.subscriptions.length = 0;
};

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'elaia-one-window-'));
  // A store with a project in it: anything that starts would touch it.
  writeFileSync(path.join(root, 'projects.json'), JSON.stringify([{ path: PROJECT }]));
  const extension = mkdtempSync(path.join(tmpdir(), 'elaia-one-window-ext-'));
  mkdirSync(path.join(extension, 'dist'));
  writeFileSync(path.join(extension, 'dist', 'elaia-cli.cjs'), '');
  fake.commands.clear();
  fake.focus.clear();
  fake.panels.length = 0;
  fake.spawn.mockClear();
  fake.execFile.mockClear();
  fake.watch.mockClear();
  context = {
    subscriptions: [],
    globalStorageUri: { fsPath: root },
    extensionUri: { fsPath: extension },
    extensionPath: extension,
    workspaceState: { get: () => undefined, update: async () => undefined },
  } as unknown as vscode.ExtensionContext;
});
afterEach(() => {
  dispose();
  vi.useRealTimers();
});

describe('the first window', () => {
  it('keeps Elaia: the app runs and the page is the real one', () => {
    const api = activate(context);
    expect(api.app).not.toBeNull();
    expect(tokens()).toEqual([`holder-${process.pid}`]);
    void fake.commands.get('elaia.open')?.();
    expect(fake.panels[0]?.webview.html).toContain('<script');
    expect(openSidebar().webview.html).toContain('<script');
  });

  it('lets go when it closes, and a reload gets Elaia back at once', () => {
    activate(context);
    dispose();
    expect(tokens()).toEqual(['free']);
    expect(activate(context).app).not.toBeNull();
  });

  it('a crash before it: a dead holder does not keep Elaia from this window', () => {
    mkdirSync(lease(), { recursive: true });
    const { pid } = spawnSync(process.execPath, ['-e', '']);
    writeFileSync(path.join(lease(), `holder-${pid}`), '');
    expect(activate(context).app).not.toBeNull();
    expect(tokens()).toEqual([`holder-${process.pid}`]);
  });
});

describe('a second window', () => {
  it('runs nothing and writes nothing', () => {
    holdByLiveWindow();
    const before = storeNow();
    const api = activate(context);
    void fake.commands.get('elaia.open')?.();
    openSidebar();
    focusWindow();
    expect(api.app).toBeNull();
    expect(storeNow()).toEqual(before);
    expect(fake.spawn).not.toHaveBeenCalled();
    expect(fake.execFile).not.toHaveBeenCalled();
    expect(fake.watch).not.toHaveBeenCalled();
  });

  it('shows the one line in the Elaia tab and in the sidebar', async () => {
    holdByLiveWindow();
    activate(context);
    void fake.commands.get('elaia.open')?.();
    expect(fake.panels[0]?.webview.html).toContain(LINE);
    expect(openSidebar().webview.html).toContain(LINE);
    // VS Code brings a tab back after a reload.
    const restored = {
      webview: { html: '', options: {}, cspSource: 'csp', onDidReceiveMessage: () => ({}) },
      onDidChangeViewState: () => ({}),
      onDidDispose: () => ({}),
    };
    await fake.serializer?.deserializeWebviewPanel(restored);
    expect(restored.webview.html).toContain(LINE);
  });

  it('starts by itself when you come to it after the first window closed, with no reload', () => {
    holdByLiveWindow();
    const api = activate(context);
    void fake.commands.get('elaia.open')?.();
    const sidebar = openSidebar();
    focusWindow();
    expect(api.app).toBeNull();
    liveWindowCloses();
    focusWindow();
    expect(api.app).not.toBeNull();
    expect(tokens()).toEqual([`holder-${process.pid}`]);
    expect(fake.panels[0]?.webview.html).toContain('<script');
    expect(sidebar.webview.html).toContain('<script');
    expect(existsSync(path.join(root, 'bin', 'elaia'))).toBe(true);
  });

  it('starts by itself on the slow timer too, and then stops trying', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    holdByLiveWindow();
    const api = activate(context);
    vi.advanceTimersByTime(60_000);
    expect(api.app).toBeNull();
    liveWindowCloses();
    vi.advanceTimersByTime(60_000);
    const started = api.app;
    expect(started).not.toBeNull();
    expect(fake.focus.size).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(api.app).toBe(started);
  });

  it('starts from Open Panel too', () => {
    holdByLiveWindow();
    const api = activate(context);
    liveWindowCloses();
    void fake.commands.get('elaia.open')?.();
    expect(api.app).not.toBeNull();
    expect(fake.panels[0]?.webview.html).toContain('<script');
  });

  it('never releases the lease of the window that holds it', () => {
    holdByLiveWindow();
    activate(context);
    dispose();
    expect(tokens()).toEqual([`holder-${process.ppid}`]);
  });
});

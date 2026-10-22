import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import * as vscode from 'vscode';
import type { ToHost, ToWebview } from '@/shared';

// The parts of node-pty Elaia uses.
interface Pty {
  onData(listener: (data: string) => void): void;
  onExit(listener: () => void): void;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
}
interface PtyModule {
  spawn(
    file: string,
    args: string[],
    options: { name: string; cols: number; rows: number; cwd: string; env: NodeJS.ProcessEnv },
  ): Pty;
}

// VS Code's own terminal engine, so nothing is built per platform. It is not a public API:
// if a VS Code moves it, the terminal says so and the rest of Elaia works.
function loadPty(): PtyModule {
  const root = vscode.env.appRoot;
  const load = createRequire(path.join(root, 'package.json'));
  for (const dir of ['node_modules.asar', 'node_modules']) {
    try {
      return load(path.join(root, dir, 'node-pty')) as PtyModule;
    } catch {
      // Not in this place: try the next one.
    }
  }
  throw new Error('Elaia could not start a terminal: this VS Code has no terminal engine.');
}

// Your environment, without what only VS Code's own processes need.
function shellEnv(): NodeJS.ProcessEnv {
  const yours = Object.entries(process.env).filter(
    ([key]) => key !== 'ELECTRON_RUN_AS_NODE' && !key.startsWith('VSCODE_'),
  );
  return { ...Object.fromEntries(yours), TERM: 'xterm-256color', COLORTERM: 'truecolor' };
}

const MAX_REPLAY = 200_000;

export type PanelShell = ReturnType<typeof panelShell>;

// One shell per Elaia tab. It starts on the first open and lives until it exits or the tab
// closes. A page that loads again gets what it printed so far.
export function panelShell(post: (message: ToWebview) => void) {
  let pty: Pty | null = null;
  let printed = '';
  const start = (cwd: string, cols: number, rows: number) => {
    const file = vscode.env.shell || process.env.SHELL || '/bin/sh';
    // macOS: a login shell, as VS Code's own terminal starts it.
    const args = process.platform === 'darwin' ? ['-l'] : [];
    const started = loadPty().spawn(file, args, {
      name: 'xterm-256color',
      cols,
      rows,
      cwd,
      env: shellEnv(),
    });
    started.onData((data) => {
      printed = (printed + data).slice(-MAX_REPLAY);
      post({ type: 'shell-output', data });
    });
    started.onExit(() => {
      if (pty !== started) return;
      pty = null;
      printed = '';
      post({ type: 'shell-exit' });
    });
    pty = started;
  };
  return {
    open(o: { project?: string; cols: number; rows: number }) {
      if (!pty) {
        const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        return start(o.project ?? folder ?? os.homedir(), o.cols, o.rows);
      }
      pty.resize(o.cols, o.rows);
      post({ type: 'shell-output', data: printed, replay: true });
    },
    input: (data: string) => pty?.write(data),
    resize: (cols: number, rows: number) => pty?.resize(cols, rows),
    // The tab closed: the shell goes too, and nothing is sent to the closed page.
    dispose() {
      const running = pty;
      pty = null;
      running?.kill();
    },
  };
}

// The terminal's messages. Only the main tab shows a terminal.
export function shellAction(msg: ToHost, shell: PanelShell | undefined): boolean {
  if (msg.type === 'shell-open') shell?.open(msg);
  else if (msg.type === 'shell-input') shell?.input(msg.data);
  else if (msg.type === 'shell-size') shell?.resize(msg.cols, msg.rows);
  else return false;
  return true;
}

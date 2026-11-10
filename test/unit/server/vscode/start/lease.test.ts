import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createLease } from '@/server/vscode/start/lease';

const SOURCE = fileURLToPath(
  new URL('../../../../../src/server/vscode/start/lease.ts', import.meta.url),
);

// A real window: its own process, on the same folder. It tries once, at the same moment as the
// others, says if it won, and stays alive until it is told to go, as a window does.
const WINDOW = `
  const lease = require(process.argv[1]).createLease(process.argv[2]);
  while (Date.now() < Number(process.argv[3]));
  console.log(lease.take());
  process.stdin.on('end', () => process.exit(0)).resume();
`;

let bundle: string;
let root: string;
let windows: ChildProcess[] = [];

const tokens = () => readdirSync(path.join(root, 'lease'));
const holdBy = (pid: number) => {
  mkdirSync(path.join(root, 'lease'), { recursive: true });
  writeFileSync(path.join(root, 'lease', `holder-${pid}`), '');
};
// A pid that ran and is gone.
const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid;

// `count` windows try at once. What each one said, once all have tried.
function race(count: number): Promise<boolean[]> {
  const at = Date.now() + 150 + count * 40;
  const tried = Array.from({ length: count }, () => {
    const child = spawn(process.execPath, ['-e', WINDOW, bundle, root, String(at)]);
    windows.push(child);
    return new Promise<boolean>((resolve) => {
      child.stdout.once('data', (data: Buffer) => resolve(data.toString().trim() === 'true'));
    });
  });
  return Promise.all(tried);
}

beforeAll(() => {
  bundle = path.join(mkdtempSync(path.join(tmpdir(), 'elaia-lease-code-')), 'lease.cjs');
  buildSync({ entryPoints: [SOURCE], outfile: bundle, platform: 'node', format: 'cjs' });
});
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'elaia-lease-'));
});
afterEach(async () => {
  const leaving = windows.map((w) => new Promise((resolve) => w.once('exit', resolve)));
  for (const w of windows) w.stdin?.end();
  await Promise.all(leaving);
  windows = [];
});

describe('the lease', { timeout: 20_000 }, () => {
  it('the first window wins, and still holds it when it asks again', () => {
    const me = createLease(root);
    expect(me.take()).toBe(true);
    expect(me.take()).toBe(true);
    expect(tokens()).toEqual([`holder-${process.pid}`]);
  });

  it('a second window does not get it while the first is alive', async () => {
    expect(createLease(root).take()).toBe(true);
    expect(await race(1)).toEqual([false]);
    expect(tokens()).toEqual([`holder-${process.pid}`]);
  });

  it("a dead holder's lease can be taken at once", () => {
    holdBy(deadPid());
    expect(createLease(root).take()).toBe(true);
    expect(tokens()).toEqual([`holder-${process.pid}`]);
  });

  it("a live holder's cannot, however old, until its pid is gone", async () => {
    const holder = spawn(process.execPath, ['-e', 'setInterval(() => undefined, 1000)']);
    holdBy(holder.pid!);
    const old = new Date('2000-01-01');
    utimesSync(path.join(root, 'lease', `holder-${holder.pid}`), old, old);
    const me = createLease(root);
    expect(me.take()).toBe(false);
    expect(tokens()).toEqual([`holder-${holder.pid}`]);
    const gone = new Promise((resolve) => holder.once('exit', resolve));
    holder.kill('SIGKILL');
    await gone;
    expect(me.take()).toBe(true);
  });

  it('releasing frees it for the next window', async () => {
    const me = createLease(root);
    me.take();
    me.release();
    expect(tokens()).toEqual(['free']);
    expect(await race(1)).toEqual([true]);
  });

  it('a window that does not hold it cannot release it', () => {
    holdBy(process.ppid);
    createLease(root).release();
    expect(tokens()).toEqual([`holder-${process.ppid}`]);
  });
});

describe('many windows starting at once', { timeout: 20_000 }, () => {
  const oneWinner = (said: boolean[]) => {
    expect(said.filter(Boolean)).toHaveLength(1);
    expect(tokens()).toHaveLength(1);
    expect(tokens()[0]).toMatch(/^holder-\d+$/);
  };

  it('the first time ever: one winner', async () => {
    oneWinner(await race(8));
  });

  it('after a clean close: one winner', async () => {
    const me = createLease(root);
    me.take();
    me.release();
    oneWinner(await race(8));
  });

  it('after a crash, as when VS Code brings back its windows: one winner', async () => {
    holdBy(deadPid());
    oneWinner(await race(8));
  });
});

import { existsSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App } from '@/server/app';
import type { Settings } from '@/server/store/settings';
import { MAIN_CHAT } from '@/shared';
import { createStore } from '@/server/store/saved';
import { FAKE_CLAUDE, fakeClaude } from '../../../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../../../support/fakePlugin';
import { makeTicket } from '../../../../support/ticket';

const FAKE = fileURLToPath(new URL('../../../../fixtures/fake-mcp-plugin.mjs', import.meta.url));
const NOT_SET_UP = 'To set it up, tell this chat: set up this project';
const OWN_TOOL_WORDS = 'Add it once, and every project can use that tool.';
let project: string;
let store: ReturnType<typeof createStore>;
let settings: Settings;
let made: App[] = [];

const app = () => {
  const a = createApp({
    store,
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    now: () => new Date().toISOString(),
  });
  made.push(a);
  return a;
};
const toolOf = (a: App) => a.store.projects.get(project)?.tool;
const lines = (a: App) => a.store.threads.read({ project, thread: MAIN_CHAT }).map((e) => e.text);
// A plugin that says whether it is installed here. `offer` gives it a button-free test id.
const plugin = (id: string, installed: boolean) => {
  const fake = fakePlugin(id);
  fake.answer('detect', { installed });
  fake.answer('tickets', [makeTicket()]);
  return fake;
};

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-find-project-')));
  store = createStore(mkdtempSync(path.join(tmpdir(), 'elaia-find-store-')));
  settings = { plugins: [], claudePath: FAKE_CLAUDE, allowedTools: [] };
});

afterEach(() => {
  for (const a of made) a.dispose();
  made = [];
});

describe("a project's workflow tool", { timeout: 20_000 }, () => {
  it('is the first plugin that says it is installed here, and it is saved for the project', async () => {
    withPlugin(store, plugin('notthere', false).plugin);
    settings.plugins = [plugin('here', true).plugin];
    const a = app();
    await a.addProject(project);
    expect(toolOf(a)).toBe('here');
    expect(a.ticket({ project, thread: makeTicket().id })).not.toBeNull();
    expect(lines(a)).toEqual([]);
  });

  it('a saved tool stays, even when another plugin says it is installed here', async () => {
    settings.plugins = [plugin('one', false).plugin, plugin('two', true).plugin];
    const a = app();
    a.store.projects.add(project);
    a.store.projects.setTool(project, 'one', 'docs');
    a.load();
    await a.refresh(project);
    expect(toolOf(a)).toBe('one');
  });

  it('asks the saved list first, then your settings, and the default workflow last', async () => {
    const answers = plugin('last', true);
    settings.defaultWorkflow = {
      plugin: `"${process.execPath}" "${FAKE}" --dir "${answers.dir}"`,
      install: '',
    };
    const a = app();
    await a.addProject(project);
    expect(toolOf(a)).toBe(path.basename(process.execPath));
    const other = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-find-project-')));
    settings.plugins = [plugin('mine', true).plugin];
    await a.addProject(other);
    expect(a.store.projects.get(other)?.tool).toBe('mine');
  });

  it('no tool: one plain line with the settings and the install command, which never runs', async () => {
    const claude = fakeClaude('turn');
    const marker = path.join(project, 'installed-it');
    settings.defaultWorkflow = { plugin: '/nowhere/tool-plugin', install: `touch ${marker}` };
    const a = app();
    await a.addProject(project);
    await a.refresh(project);
    const said = lines(a);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('elaia.plugins or elaia.defaultWorkflow');
    expect(said[0]).toContain(`touch ${marker}`);
    // Last, the way for a person who has a workflow tool of their own.
    expect(said[0]).toMatch(
      /touch .*Use another workflow tool\? Tell this chat: build an Elaia plugin for <your tool>\./,
    );
    expect(existsSync(marker)).toBe(false);
    expect(toolOf(a)).toBeNull();
    // The chat still helps with the code.
    await a.send({ project, thread: MAIN_CHAT }, 'hello');
    expect(claude.calls()).toHaveLength(1);
  });

  it('a Clear hides the line: it comes back, once', async () => {
    const a = app();
    await a.addProject(project);
    a.clearChat({ project, thread: MAIN_CHAT });
    await a.refresh(project);
    await a.refresh(project);
    const all = a.store.threads.read({ project, thread: MAIN_CHAT });
    const cut = all.findLastIndex((e) => e.kind === 'cleared');
    expect(all.slice(cut + 1)).toHaveLength(1);
  });

  it('its plugin works but the repo is not set up: one line; you start the setup, Elaia never does', async () => {
    const claude = fakeClaude('turn');
    const fake = plugin('faketool', false);
    settings.plugins = [fake.plugin];
    const a = app();
    await a.addProject(project);
    await a.refresh(project);
    expect(lines(a).filter((t) => t.includes(NOT_SET_UP))).toHaveLength(1);
    // It says who does the setup.
    expect(lines(a).find((t) => t.includes(NOT_SET_UP))).toMatch(
      /set up this project\. Claude will do it\./,
    );
    // Another tool is one sentence away, here too, and its plugin serves every project.
    expect(lines(a).find((t) => t.includes(NOT_SET_UP))).toContain(OWN_TOOL_WORDS);
    expect(claude.calls()).toEqual([]);
    expect(toolOf(a)).toBeNull();
    // Your words reach a chat that knows the tool's rules.
    await a.send({ project, thread: MAIN_CHAT }, 'set up this project');
    const args = claude.calls()[0]?.args ?? [];
    expect(args[args.indexOf('--append-system-prompt') + 1]).toContain('Run faketool as');
    // The chat set it up: the tool now says so, and it is saved.
    fake.answer('detect', { installed: true });
    await a.refresh(project);
    expect(toolOf(a)).toBe('faketool');
  });

  it('an old project with no tool, saved as waiting for a pick, finds its tool too', async () => {
    settings.plugins = [plugin('here', true).plugin];
    const old = [{ path: project, name: 'p', tool: null, docsDir: null, ask: true }];
    writeFileSync(path.join(store.root, 'projects.json'), JSON.stringify(old));
    const a = app();
    a.load();
    await a.refresh(project);
    expect(toolOf(a)).toBe('here');
  });
});

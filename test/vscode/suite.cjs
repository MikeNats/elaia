// Runs inside VS Code. Uses the fake workflow tool plugin (test/fixtures) and no agent.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  renameSync,
  writeFileSync,
} = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vscode = require('vscode');

const FAKE = path.join(__dirname, '..', 'fixtures', 'fake-mcp-plugin.mjs');
// run.mjs passes its own Node: VS Code's own program is no plain Node.
const NODE = process.env.ELAIA_SMOKE_NODE || 'node';
const ID = '2026-10-17-smoke-test';

// What the fake plugin says about itself (the same as FAKE_INFO in test/support/fakePlugin.ts).
const INFO = {
  id: 'faketool',
  name: 'Fake tool',
  watch: { dir: '.faketool', files: 'state\\.json$' },
  docsDir: 'docs/faketool',
  allowedTools: ['Bash(faketool:*)'],
  chatRules: 'Run faketool as `faketool …`.',
  newTicketRules: 'One ticket: run `faketool create "<idea>"`.',
  planFile: 'docs/faketool/{id}/plan.md',
};

// One generic ticket, as every tool's plugin gives it.
const TICKET = {
  id: ID,
  title: 'smoke test',
  created: null,
  stage: 'planned',
  summary: 'planned',
  working: false,
  waitsForYou: null,
  builder: 'idle',
  commits: [],
  checks: null,
  review: { state: 'none', findings: [] },
  criteria: [],
  qa: { state: 'none', results: [] },
  started: true,
  specPath: `docs/faketool/${ID}/spec.md`,
  planPath: `docs/faketool/${ID}/plan.md`,
  worktree: null,
  branch: null,
  prUrl: null,
};

async function until(check, what) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`timed out waiting for: ${what}`);
}

function repo() {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'elaia-smoke-')));
  const run = (cmd, args) => execFileSync(cmd, args, { cwd: dir, encoding: 'utf8' });
  run('git', ['init', '-q', '-b', 'main']);
  run('git', [
    '-c',
    'user.email=t@t',
    '-c',
    'user.name=t',
    'commit',
    '-q',
    '--allow-empty',
    '-m',
    'init',
  ]);
  return dir;
}

// The fake plugin's answer folder: it is set up here and has one ticket.
function answers() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'elaia-smoke-plugin-'));
  const answer = (tool, result) =>
    writeFileSync(path.join(dir, `${tool}.json`), JSON.stringify(result));
  answer('describe', INFO);
  answer('detect', { installed: true });
  answer('tickets', [TICKET]);
  return dir;
}

// Another live window holds Elaia: this one starts nothing, then starts once that window is gone.
async function startAfterOtherWindow(ext) {
  const store = process.env.ELAIA_SMOKE_STORE;
  const holder = path.join(store, 'lease', `holder-${process.ppid}`);
  mkdirSync(path.dirname(holder), { recursive: true });
  writeFileSync(holder, '');
  const api = await ext.activate();
  assert.equal(api.app, null, 'a second window runs nothing');
  await vscode.commands.executeCommand('elaia.open');
  await until(() => api.isPanelOpen(), 'the Elaia panel to open');
  assert.equal(api.app, null, 'opening the panel there starts nothing');
  assert.deepEqual(readdirSync(store), ['lease'], 'a second window writes nothing');
  renameSync(holder, path.join(store, 'lease', 'free'));
  await vscode.commands.executeCommand('elaia.open');
  return api;
}

exports.run = async function run() {
  const ext = vscode.extensions.getExtension('mtsougkranis.elaia');
  assert.ok(ext, 'Elaia is installed in the test VS Code');
  const api = await startAfterOtherWindow(ext);
  assert.ok(api.app, 'Elaia started with no reload: its settings are valid');

  const dir = repo();
  // A plugin saved on this machine: it says it is set up in the project, so Elaia finds it.
  const plugin = { id: 'faketool', command: NODE, args: [FAKE, '--dir', answers()], env: {} };
  writeFileSync(path.join(api.app.store.root, 'plugins.json'), JSON.stringify([plugin]));
  await api.app.addProject(dir);
  assert.equal(api.app.store.projects.get(dir)?.tool, 'faketool', 'the plugin is found');
  await until(() => api.app.ticket({ project: dir, thread: ID }), 'the ticket to show in Elaia');
  console.log('Elaia smoke test passed: panel opened, project added, tool found, ticket listed.');
};

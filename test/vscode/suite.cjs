// Runs inside VS Code. Uses the fake workflow tool plugin (test/fixtures) and no agent.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, realpathSync, writeFileSync } = require('node:fs');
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
  worktreesDir: '.worktrees',
  docsDir: 'docs/faketool',
  lockedFiles: ['.faketool/**'],
  lockedOutsideMain: ['.faketool.json'],
  allowedTools: ['Bash(faketool:*)'],
  blocked: {
    planning: ['Bash(faketool plan *)'],
    creating: ['Bash(faketool create *)'],
    shared: ['Bash(faketool sweep *)'],
    pushing: ['Bash(faketool push *)'],
    otherTicket: ['Bash(faketool * {id})'],
  },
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
  personSteps: [],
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

exports.run = async function run() {
  const ext = vscode.extensions.getExtension('mtsougkranis.elaia');
  assert.ok(ext, 'Elaia is installed in the test VS Code');
  const api = await ext.activate();
  assert.ok(api.app, 'Elaia started: its settings are valid');

  await vscode.commands.executeCommand('elaia.open');
  await until(() => api.isPanelOpen(), 'the Elaia panel to open');

  const dir = repo();
  await api.app.addProject(dir);
  // A new project: the card asks for the default workflow or your own; you may type its command.
  const main = api.app.store.threads.read({ project: dir, thread: 'project' });
  const card = main.find((e) => (e.actions ?? []).some((a) => a.kind === 'use-default'));
  assert.ok(card && card.text.includes('Which workflow'), 'Elaia asks for a workflow tool');
  // Type the plugin command in the main chat, as you would. Nothing runs until Run it.
  const line = `"${NODE}" "${FAKE}" --dir "${answers()}"`;
  await api.app.send({ project: dir, thread: 'project' }, line);
  const asked = api.app.store.threads.read({ project: dir, thread: 'project' }).at(-1);
  const run = (asked?.actions ?? []).find((a) => a.kind === 'run-plugin');
  assert.ok(run, 'Elaia asks before it runs the typed line');
  assert.equal(api.app.store.projects.get(dir)?.tool, null, 'nothing ran yet');
  await api.app.runPlugin(dir, run.value);
  assert.equal(api.app.store.projects.get(dir)?.tool, 'faketool', 'the typed plugin is used');
  await until(() => api.app.ticket({ project: dir, thread: ID }), 'the ticket to show in Elaia');
  console.log('Elaia smoke test passed: panel opened, project added, tool given, ticket listed.');
};

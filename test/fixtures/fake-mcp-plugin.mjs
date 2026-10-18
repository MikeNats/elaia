#!/usr/bin/env node
// A stand-in workflow tool plugin: an MCP server that answers each tool from
// <FAKE_PLUGIN_DIR>/<tool>.json (or fails with <tool>.error) and logs every call and start.
// Modes, by a file in that folder: stay (keeps running when stdin closes), silent (never
// answers), crash (writes the file's words to stderr and exits 1), quit (exits the moment
// stdin closes, even in the middle of a call).
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { setInterval, setTimeout } from 'node:timers';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

// Its answer folder: FAKE_PLUGIN_DIR, or `--dir <folder>` (a command you type has no env).
const at = process.argv.indexOf('--dir');
const dir = process.env.FAKE_PLUGIN_DIR ?? (at > 0 ? process.argv[at + 1] : '');
const file = (name) => path.join(dir, name);
const read = (name) => JSON.parse(readFileSync(file(name), 'utf8'));
const ALL = [
  'describe', 'detect', 'tickets', 'ticket', 'tokens', 'runs', 'create', 'next', 'start-work',
  'start-build', 'close', 'cancel', 'base-branch', 'agent-command', 'cannot-run-alone',
  'setup-status', 'install', 'setup-steps', 'run-setup-step', 'setup-findings', 'keep-finding',
  'change-finding', 'setup-files', 'setup-prompt', 'plan-prompt', 'ticket-rules', 'push-prompt',
  'trust-items',
];
appendFileSync(file('starts.log'), `${JSON.stringify({ pid: process.pid, cwd: process.cwd() })}\n`);
if (existsSync(file('crash'))) {
  process.stderr.write(readFileSync(file('crash'), 'utf8'));
  process.exit(1);
}
if (existsSync(file('stay')) || existsSync(file('silent'))) setInterval(() => undefined, 1_000);
if (existsSync(file('quit'))) process.stdin.on('end', () => process.exit(0));
const offers = existsSync(file('offers.json')) ? read('offers.json') : ALL;
// What a quiet tool answers when a test set nothing: no tickets, nothing to run, all fine.
const ok = { code: 0, stdout: '', stderr: '' };
const DEFAULTS = {
  detect: { installed: false }, tickets: [], ticket: null, tokens: [], runs: {}, next: [],
  create: { id: 'new-ticket' }, 'start-work': ok, 'start-build': ok, close: ok, cancel: ok,
  'base-branch': 'main', 'agent-command': null, 'cannot-run-alone': null, 'setup-status': [],
  install: ok, 'setup-steps': [], 'run-setup-step': ok, 'setup-findings': [], 'keep-finding': ok,
  'change-finding': '', 'setup-files': [], 'setup-prompt': '', 'plan-prompt': 'Plan it.',
  'ticket-rules': '', 'push-prompt': 'Push it.', 'trust-items': [],
};
const server = new McpServer({ name: 'fake', version: '1.0.0' });
const input = { project: z.string(), args: z.record(z.string(), z.unknown()).optional() };

for (const tool of offers) {
  server.registerTool(tool, { inputSchema: input }, async ({ project, args }) => {
    appendFileSync(file('calls.log'), `${JSON.stringify({ tool, project, args: args ?? {} })}\n`);
    // A slow tool: <tool>.delay holds how many ms it waits before it answers.
    if (existsSync(file(`${tool}.delay`))) {
      await new Promise((r) => setTimeout(r, Number(readFileSync(file(`${tool}.delay`), 'utf8'))));
    }
    if (existsSync(file(`${tool}.error`))) {
      return { isError: true, content: [{ type: 'text', text: readFileSync(file(`${tool}.error`), 'utf8') }] };
    }
    if (existsSync(file(`${tool}.raw`))) {
      return { content: [{ type: 'text', text: readFileSync(file(`${tool}.raw`), 'utf8') }] };
    }
    const result = existsSync(file(`${tool}.json`)) ? read(`${tool}.json`) : (DEFAULTS[tool] ?? null);
    return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: { result } };
  });
}

if (!existsSync(file('silent'))) void server.connect(new StdioServerTransport());

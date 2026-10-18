#!/usr/bin/env node
// A stand-in workflow tool plugin: an MCP server that answers each tool from
// <FAKE_PLUGIN_DIR>/<tool>.json (or fails with <tool>.error) and logs every call.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const dir = process.env.FAKE_PLUGIN_DIR ?? '';
const file = (name) => path.join(dir, name);
const read = (name) => JSON.parse(readFileSync(file(name), 'utf8'));
const ALL = [
  'describe', 'detect', 'tickets', 'ticket', 'tokens', 'runs', 'create', 'next', 'start-work',
  'start-build', 'close', 'cancel', 'base-branch', 'agent-command', 'cannot-run-alone',
  'setup-status', 'install', 'setup-steps', 'run-setup-step', 'setup-findings', 'keep-finding',
  'change-finding', 'setup-files', 'setup-prompt', 'plan-prompt', 'ticket-rules', 'push-prompt',
  'trust-items',
];
const offers = existsSync(file('offers.json')) ? read('offers.json') : ALL;
const server = new McpServer({ name: 'fake', version: '1.0.0' });
const input = { project: z.string(), args: z.record(z.string(), z.unknown()).optional() };

for (const tool of offers) {
  server.registerTool(tool, { inputSchema: input }, async ({ project, args }) => {
    appendFileSync(file('calls.log'), `${JSON.stringify({ tool, project, args: args ?? {} })}\n`);
    if (existsSync(file(`${tool}.error`))) {
      return { isError: true, content: [{ type: 'text', text: readFileSync(file(`${tool}.error`), 'utf8') }] };
    }
    if (existsSync(file(`${tool}.raw`))) {
      return { content: [{ type: 'text', text: readFileSync(file(`${tool}.raw`), 'utf8') }] };
    }
    const result = existsSync(file(`${tool}.json`)) ? read(`${tool}.json`) : null;
    return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: { result } };
  });
}

void server.connect(new StdioServerTransport());

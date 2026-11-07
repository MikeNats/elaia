#!/usr/bin/env node
// A fake ACP agent, like `copilot --acp`. What it does is decided by words in the prompt.
// Every prompt it gets is added to $FAKE_ACP_LOG, one JSON line each, with how it was started.
import { appendFileSync } from 'node:fs';
import { Readable, Writable } from 'node:stream';
import { setTimeout } from 'node:timers';
import { agent, ndJsonStream, PROTOCOL_VERSION, RequestError } from '@agentclientprotocol/sdk';

let made = 0;
const cancelled = new Set();
const say = (client, sessionId, text) =>
  client.notify('session/update', {
    sessionId,
    update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } },
  });
const ask = (client, sessionId, toolCall) =>
  client.request('session/request_permission', {
    sessionId,
    toolCall,
    options: [
      { optionId: 'yes', name: 'Allow', kind: 'allow_once' },
      { optionId: 'no', name: 'Reject', kind: 'reject_once' },
    ],
  });
const picked = (answer) => (answer.outcome.outcome === 'selected' ? answer.outcome.optionId : 'none');

const app = agent()
  .onRequest('initialize', () => ({
    protocolVersion: PROTOCOL_VERSION,
    agentCapabilities: { loadSession: true, promptCapabilities: { image: false } },
  }))
  // FAKE_ACP_AUTH=required: not logged in, as the real one says it.
  .onRequest('session/new', () => {
    if (process.env.FAKE_ACP_AUTH === 'required') throw RequestError.authRequired();
    return { sessionId: `fake-${++made}` };
  })
  .onRequest('session/load', async ({ params, client }) => {
    if (!params.sessionId.startsWith('fake-')) throw new Error('no such session');
    // A real agent replays the old chat while it loads.
    await say(client, params.sessionId, 'OLD REPLAY');
    return {};
  })
  .onNotification('session/cancel', ({ params }) => cancelled.add(params.sessionId))
  .onRequest('session/prompt', async ({ params, client }) => {
    const { sessionId } = params;
    const text = params.prompt.map((b) => b.text ?? '').join(' ');
    if (process.env.FAKE_ACP_LOG) appendFileSync(process.env.FAKE_ACP_LOG, `${JSON.stringify({ sessionId, text, argv: process.argv.slice(2), agent: process.env.ELAIA_AGENT, home: process.env.COPILOT_HOME, pid: process.pid })}\n`);
    if (text.includes('SLOW')) {
      while (!cancelled.has(sessionId)) await new Promise((r) => setTimeout(r, 20));
      return { stopReason: 'cancelled' };
    }
    if (text.includes('TOOL')) {
      await client.notify('session/update', {
        sessionId,
        update: { sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Read a.ts', kind: 'read' },
      });
    }
    await say(client, sessionId, 'Hello ');
    await say(client, sessionId, 'world.');
    if (text.includes('EDIT')) {
      const answer = await ask(client, sessionId, { toolCallId: 'e1', title: 'Edit a.ts', kind: 'edit' });
      await say(client, sessionId, ` edit: ${picked(answer)}`);
    }
    if (text.includes('RUN')) {
      const toolCall = { toolCallId: 'r1', title: 'Run', kind: 'execute', rawInput: { command: 'git commit -m x' } };
      await say(client, sessionId, ` run: ${picked(await ask(client, sessionId, toolCall))}`);
    }
    if (text.includes('LOOK')) {
      const toolCall = { toolCallId: 'l1', title: 'Run', kind: 'execute', rawInput: { command: 'git log --oneline -3' } };
      await say(client, sessionId, ` look: ${picked(await ask(client, sessionId, toolCall))}`);
    }
    return { stopReason: 'end_turn' };
  });

app.connect(ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));

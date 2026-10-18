#!/usr/bin/env node
// A stand-in plugin: it prints FAKE_PLUGIN_ANSWER as its answer, and logs the request it got.
import { appendFileSync } from 'node:fs';

let input = '';
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', () => {
  if (process.env.FAKE_PLUGIN_LOG) appendFileSync(process.env.FAKE_PLUGIN_LOG, `${input}\n`);
  process.stdout.write(process.env.FAKE_PLUGIN_ANSWER ?? '');
  if (process.env.FAKE_PLUGIN_STDERR) process.stderr.write(process.env.FAKE_PLUGIN_STDERR);
});

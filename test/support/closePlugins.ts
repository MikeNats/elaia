import { afterEach } from 'vitest';
import { closePlugins } from '@/plugins';

// Every test's plugins stop after it: a plugin is a long-running MCP server.
afterEach(() => closePlugins());

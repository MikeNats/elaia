import { afterEach } from 'vitest';
import { closePlugins } from '@/server/services/workflow/connect';

// Every test's plugins stop after it: a plugin is a long-running MCP server.
afterEach(() => closePlugins());

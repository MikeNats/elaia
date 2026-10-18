import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const alias = { '@': fileURLToPath(new URL('./src', import.meta.url)) };

export default defineConfig({
  test: {
    coverage: { include: ['src/**'], exclude: ['src/host/**', 'src/webview/main.tsx'] },
    projects: [
      {
        resolve: { alias },
        test: {
          name: 'unit',
          globalSetup: ['test/support/buildPlugins.ts'],
          setupFiles: ['test/support/closePlugins.ts'],
          include: ['test/unit/**/*.test.ts', 'test/plugins/**/*.test.ts'],
          exclude: ['test/plugins/**/real/**'],
          environment: 'node',
          // The unit suite stays fast: no test waits on a real agent.
          testTimeout: 5_000,
        },
      },
      {
        resolve: { alias },
        test: {
          name: 'webview',
          include: ['test/webview/**/*.test.tsx'],
          environment: 'jsdom',
          testTimeout: 5_000,
        },
      },
      {
        resolve: { alias },
        test: {
          name: 'glafka',
          globalSetup: ['test/support/buildPlugins.ts'],
          setupFiles: ['test/support/closePlugins.ts'],
          include: ['test/plugins/glafka/real/**/*.test.ts'],
          environment: 'node',
          // Runs the real glafka CLI on a temp git repo.
          testTimeout: 60_000,
        },
      },
    ],
  },
});

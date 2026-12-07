import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const alias = { '@': fileURLToPath(new URL('./src', import.meta.url)) };

export default defineConfig({
  test: {
    coverage: {
      include: ['src/**'],
      exclude: [
        'src/server/main.ts',
        'src/server/routes/**',
        'src/server/vscode/**',
        'src/client/main.tsx',
      ],
    },
    projects: [
      {
        resolve: { alias },
        test: {
          name: 'unit',
          setupFiles: ['test/support/closePlugins.ts', 'test/support/disposeApps.ts'],
          include: ['test/unit/**/*.test.ts'],
          environment: 'node',
          // The unit suite stays fast: no test waits on a real agent.
          testTimeout: 5_000,
        },
      },
      {
        resolve: { alias },
        test: {
          name: 'client',
          include: ['test/client/**/*.test.tsx'],
          setupFiles: ['test/support/emptyDrafts.ts'],
          environment: 'jsdom',
          testTimeout: 5_000,
        },
      },
      {
        resolve: { alias },
        // Only by hand (`npm run test:e2e`): a real agent, real cost, up to 100 minutes.
        test: { name: 'e2e', include: ['test/e2e/**/*.test.ts'], environment: 'node' },
      },
    ],
  },
});

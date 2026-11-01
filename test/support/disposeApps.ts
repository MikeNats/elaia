import { afterEach, vi } from 'vitest';

// Every app a test made. Each is disposed after its test, so no agent or plugin outlives it.
const made = vi.hoisted(() => new Set<{ dispose(): unknown }>());

vi.mock('@/server/app', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/server/app')>();
  return {
    ...real,
    createApp: (...args: Parameters<typeof real.createApp>) => {
      const app = real.createApp(...args);
      made.add(app);
      return app;
    },
  };
});

afterEach(async () => {
  const apps = [...made];
  made.clear();
  await Promise.all(apps.map((a) => a.dispose()));
});

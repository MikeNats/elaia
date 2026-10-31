import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

// Module boundaries: a folder's index.ts is its only public surface. An area inside an area
// (agents/run in agents) is let through by its parent, as an index.
const AREAS = [
  'shared',
  'services/agents',
  'services/agents/run',
  'services/agents/read',
  'services/tools',
  'services/tools/plugin',
  'services/tools/calls',
  'services/memory',
  'services/memory/search',
  'store/saved',
  'store/epics',
  'features/inspect/code',
];

const inner = (name) =>
  AREAS.filter((a) => a.startsWith(`${name}/`) && !a.slice(name.length + 1).includes('/'));

const boundaries = AREAS.map((name) => ({
  group: [
    `**/${name}/*`,
    `!**/${name}/index`,
    `!**/${name}/index.js`,
    ...inner(name).map((a) => `!**/${a}`),
  ],
  message: `import from the ${name} folder's index — the internals are not the public surface`,
}));

// Only the VS Code side may touch VS Code. Everything else stays testable in plain Node.
const NO_VSCODE = {
  name: 'vscode',
  message: 'only src/server/main.ts, routes/ and vscode/ may import vscode — pass it in instead',
};

// The VS Code side (main.ts, routes/, vscode/) starts the app: nothing imports it.
const VSCODE_SIDE = {
  group: ['**/server/main', '**/routes/*', '**/vscode/*'],
  message: 'the VS Code side starts the app: nothing imports it',
};

// The app's parts. The VS Code side and the lower folders reach them only through @/server/app.
const APP_PARTS = {
  group: [
    '**/features/*',
    '**/store/state',
    '**/store/types',
    '**/store/settings',
    '**/utils/oneAtATime',
  ],
  message: 'import @/server/app, not its parts',
};

// The client and shared types run in a browser too, so no Node built-ins.
const NO_NODE = { group: ['node:*'], message: 'the client runs in a browser — no Node modules' };

// The two sides talk only by messages. Anchored, so a package's own `client/` folder is fine.
const NO_SERVER = {
  group: ['@/server', '@/server/*', '../**/server/*'],
  message: 'the client talks to the server by messages',
};
const NO_CLIENT = {
  group: ['@/client', '@/client/*', '../**/client/*'],
  message: 'the server talks to the client by messages',
};

export default [
  {
    ignores: ['node_modules/**', 'dist/**', 'coverage/**', '.vscode-test/**', '.worktrees/**'],
  },
  // Folders that start with a dot hold tools' own state (a workflow tool's install, say).
  { ignores: ['.*/**'] },

  { files: ['**/*.js', '**/*.mjs'], ...js.configs.recommended },
  {
    files: ['scripts/**/*.mjs', 'test/**/*.mjs', 'eslint.config.js'],
    languageOptions: {
      globals: { process: 'readonly', console: 'readonly', URL: 'readonly', Buffer: 'readonly' },
    },
  },

  ...tseslint.configs.recommended.map((c) => ({ ...c, files: ['**/*.ts', '**/*.tsx'] })),

  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'error',
      // Mandatory, not advisory. Over the limit? Split into a folder with an index.
      'max-lines': ['error', { max: 100, skipBlankLines: true, skipComments: true }],
      'max-lines-per-function': ['error', { max: 60, skipBlankLines: true, skipComments: true }],
      'no-restricted-imports': [
        'error',
        { paths: [NO_VSCODE], patterns: [...boundaries, VSCODE_SIDE, NO_CLIENT] },
      ],
    },
  },

  {
    files: ['src/server/main.ts', 'src/server/routes/**/*.ts', 'src/server/vscode/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [...boundaries, APP_PARTS, NO_CLIENT] }],
    },
  },

  {
    files: [
      'src/server/services/**/*.ts',
      'src/server/store/saved/**/*.ts',
      'src/server/store/epics/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: [NO_VSCODE], patterns: [...boundaries, VSCODE_SIDE, APP_PARTS, NO_CLIENT] },
      ],
    },
  },

  {
    files: ['src/client/**/*.ts', 'src/client/**/*.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: [NO_VSCODE], patterns: [...boundaries, NO_NODE, NO_SERVER] },
      ],
    },
  },

  {
    files: ['src/shared/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: [NO_VSCODE], patterns: [...boundaries, NO_NODE, NO_SERVER, NO_CLIENT] },
      ],
    },
  },

  // Long test files are usually fine. Long production files rarely are.
  {
    files: ['test/**/*.ts', 'test/**/*.tsx'],
    rules: { 'max-lines': 'off', 'max-lines-per-function': 'off', 'no-restricted-imports': 'off' },
  },

  prettier,
];

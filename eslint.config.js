import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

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

// Services and the saved store sit below the features: they never reach up.
const NO_FEATURES = {
  group: ['**/features/*'],
  message: 'services and the saved store do not know the features: pass it in instead',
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

// The plan map core runs in any harness: no VS Code, no Elaia app, no page.
const NO_APP = {
  group: ['@/server', '@/server/*', '@/client', '@/client/*', '../**/server/*', '../**/client/*'],
  message: 'the plan map core stands alone: it uses only Node and @/shared/planMap',
};

// Features sit in this order, and each imports only the ones before it. A call up to a later one
// goes through app.hooks (store/inMemory.ts), which app.ts sets.
const FEATURES = ['setup', 'chats', 'tickets', 'epics', 'settings', 'projects'];
const featureLayers = FEATURES.map((name, i) => {
  const above = FEATURES.slice(i + 1);
  const up = {
    group: above.map((f) => `**/${f}/*`),
    message: `${name} sits below ${above.join(', ')}: call up through app.hooks`,
  };
  return {
    files: [`src/server/features/${name}/**/*.ts`],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: [NO_VSCODE], patterns: [VSCODE_SIDE, NO_CLIENT, ...(above.length ? [up] : [])] },
      ],
    },
  };
});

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
      // Mandatory, not advisory. Over the limit? Split by a real job, with a plain name.
      'max-lines': ['error', { max: 300, skipBlankLines: true, skipComments: true }],
      // The one long function is the one switch over every message from the client.
      'max-lines-per-function': ['error', { max: 70, skipBlankLines: true, skipComments: true }],
      'no-restricted-imports': [
        'error',
        { paths: [NO_VSCODE], patterns: [VSCODE_SIDE, NO_CLIENT] },
      ],
    },
  },

  ...featureLayers,

  {
    files: ['src/server/main.ts', 'src/server/routes/**/*.ts', 'src/server/vscode/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [NO_CLIENT] }],
    },
  },

  {
    files: [
      'src/server/services/**/*.ts',
      'src/server/store/saved/**/*.ts',
      'src/server/store/inRepo/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: [NO_VSCODE], patterns: [VSCODE_SIDE, NO_FEATURES, NO_CLIENT] },
      ],
    },
  },

  {
    files: ['src/client/**/*.ts', 'src/client/**/*.tsx'],
    rules: {
      'no-restricted-imports': ['error', { paths: [NO_VSCODE], patterns: [NO_NODE, NO_SERVER] }],
    },
  },

  {
    files: ['src/shared/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: [NO_VSCODE], patterns: [NO_NODE, NO_SERVER, NO_CLIENT] },
      ],
    },
  },

  {
    files: ['src/planmap/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { paths: [NO_VSCODE], patterns: [NO_APP] }],
    },
  },

  // Long test files are usually fine. Long production files rarely are.
  {
    files: ['test/**/*.ts', 'test/**/*.tsx'],
    rules: { 'max-lines': 'off', 'max-lines-per-function': 'off', 'no-restricted-imports': 'off' },
  },

  prettier,
];

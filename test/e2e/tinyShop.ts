import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// A tiny repo for the end-to-end run: one function, one test, one commit.
const FILES: Record<string, string> = {
  '.gitignore': 'node_modules/\n',
  'README.md': '# tiny-shop\n\nA tiny greeting library for the shop. Run `npm test`.\n',
  'package.json': `${JSON.stringify(
    {
      name: 'tiny-shop',
      version: '1.0.0',
      private: true,
      type: 'module',
      scripts: { check: 'node --check src/greet.js', test: 'node --test' },
    },
    null,
    2,
  )}\n`,
  'src/greet.js':
    '// Says hello to a customer by name.\nexport function greet(name) {\n  return `Hello, ${name}!`;\n}\n',
  'test/greet.test.js': [
    "import { test } from 'node:test';",
    "import assert from 'node:assert/strict';",
    "import { greet } from '../src/greet.js';",
    '',
    "test('greet says hello by name', () => {",
    "  assert.equal(greet('Ana'), 'Hello, Ana!');",
    '});',
    '',
  ].join('\n'),
};

// Made once in `dir`; a later run in the same folder goes on with it.
export function tinyShop(dir: string): string {
  const repo = path.join(dir, 'tiny-shop');
  if (existsSync(repo)) return repo;
  for (const [file, text] of Object.entries(FILES)) {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), text);
  }
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' });
  git('init', '-q', '-b', 'main');
  git('add', '.');
  git(
    '-c',
    'user.name=Elaia e2e',
    '-c',
    'user.email=e2e@elaia.invalid',
    'commit',
    '-qm',
    'tiny shop',
  );
  return repo;
}

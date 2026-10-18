// Two bundles: the extension host (Node, CommonJS) and the webview (browser).
import { build } from 'esbuild';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { bundledPackages, noticesText } from './notices.mjs';

// The @/ alias comes from tsconfig paths, which esbuild reads itself.
const common = { bundle: true, sourcemap: true, metafile: true, logLevel: 'info' };

const host = await build({
  ...common,
  entryPoints: ['src/host/index.ts'],
  outfile: 'dist/extension.cjs',
  platform: 'node',
  format: 'cjs',
  // VS Code 1.95 ships Node 20.
  target: 'node20',
  external: ['vscode'],
});

// The `elaia` command agents run to search what Elaia remembers. Plain Node, no VS Code.
const cli = await build({
  ...common,
  entryPoints: ['src/memory/cli.ts'],
  outfile: 'dist/elaia-cli.cjs',
  platform: 'node',
  format: 'cjs',
  target: 'node18',
});

// plugins/<id>/main.ts → dist/plugins/<id>.cjs.
function pluginEntries() {
  return Object.fromEntries(
    readdirSync('plugins')
      .filter((id) => existsSync(`plugins/${id}/main.ts`))
      .map((id) => [id, `plugins/${id}/main.ts`]),
  );
}

// Workflow tool plugins that ship with Elaia: each is its own program, run as a command.
const plugins = await build({
  ...common,
  entryPoints: pluginEntries(),
  outdir: 'dist/plugins',
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  // Plain names: the host finds them as dist/plugins/<id>.cjs.
  outExtension: { '.js': '.cjs' },
  sourcemap: false,
});

const webview = await build({
  ...common,
  entryPoints: { main: 'src/webview/main.tsx' },
  outdir: 'dist/webview',
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  jsx: 'automatic',
  // Fixed names, so the HTML can point at them without a manifest.
  entryNames: '[name]',
  define: { 'process.env.NODE_ENV': '"production"' },
  // The logo goes inside the bundle, so the page needs no extra file.
  loader: { '.svg': 'dataurl' },
  minify: true,
});

// Every library the bundles hold ships its license with the vsix.
const metafiles = [host.metafile, cli.metafile, plugins.metafile, webview.metafile];
const packages = bundledPackages(metafiles, process.cwd());
writeFileSync('dist/THIRD-PARTY-NOTICES.txt', noticesText(packages));

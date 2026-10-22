import { FitAddon } from '@xterm/addon-fit';
import { Terminal, type ITheme } from '@xterm/xterm';
import type { Post } from './host';

// The page's nonce. The browser shows it only while this bundle first runs.
const NONCE = document.currentScript?.nonce ?? '';
let stylesAllowed = false;

// xterm adds its own <style> tags. The page runs only styles that carry its nonce.
function allowXtermStyles() {
  if (stylesAllowed) return;
  stylesAllowed = true;
  const create = document.createElement.bind(document);
  document.createElement = ((tag: string, options?: ElementCreationOptions) => {
    const element = create(tag, options);
    if (tag.toLowerCase() === 'style') element.setAttribute('nonce', NONCE);
    return element;
  }) as typeof document.createElement;
}

const css = (name: string) =>
  getComputedStyle(document.body).getPropertyValue(`--vscode-${name}`).trim() || undefined;
const COLORS = ['Black', 'Red', 'Green', 'Yellow', 'Blue', 'Magenta', 'Cyan', 'White'];

// VS Code's own terminal colours. A theme without them falls back to the panel's.
function terminalTheme(): ITheme {
  const ansi = COLORS.flatMap((c) => [
    [c.toLowerCase(), css(`terminal-ansi${c}`)],
    [`bright${c}`, css(`terminal-ansiBright${c}`)],
  ]);
  return {
    ...Object.fromEntries(ansi),
    background: css('terminal-background') ?? css('panel-background'),
    foreground: css('terminal-foreground') ?? css('foreground'),
    cursor: css('terminalCursor-foreground'),
    selectionBackground: css('terminal-selectionBackground'),
  };
}

export type Shell = ReturnType<typeof startShell>;

// A terminal in `box`, wired to a shell in the host. It fits the box whenever the box changes.
export function startShell(box: HTMLElement, project: string | null, post: Post) {
  allowXtermStyles();
  const term = new Terminal({
    fontFamily: css('editor-font-family') ?? 'monospace',
    fontSize: parseInt(css('editor-font-size') ?? '13', 10),
    theme: terminalTheme(),
    cursorBlink: true,
    scrollback: 5000,
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.open(box);
  // A hidden box has no size: nothing to fit.
  const refit = () => box.offsetHeight > 0 && fit.fit();
  refit();
  term.onData((data) => post({ type: 'shell-input', data }));
  term.onResize(({ cols, rows }) => post({ type: 'shell-size', cols, rows }));
  post({ type: 'shell-open', cols: term.cols, rows: term.rows, ...(project ? { project } : {}) });
  const sizes = new ResizeObserver(refit);
  sizes.observe(box);
  // A theme switch in VS Code changes the page's colours: the terminal follows.
  const themes = new MutationObserver(() => (term.options.theme = terminalTheme()));
  themes.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  return {
    term,
    dispose() {
      sizes.disconnect();
      themes.disconnect();
      term.dispose();
    },
  };
}

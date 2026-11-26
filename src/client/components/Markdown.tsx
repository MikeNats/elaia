import ReactMarkdown, { type Components } from 'react-markdown';
import mermaid from 'mermaid';
import { memo, useEffect, useState } from 'react';
import { REMARK_PLUGINS } from '@/client/components/guardrails/output/markdownSafety';
import { MERMAID_STRICT, pictureSrc } from '@/client/components/guardrails/output/mermaidSafety';

type Node = {
  type: string;
  value?: string;
  children?: Node[];
  properties?: { className?: unknown };
};

// All the words inside a node.
const textOf = (node: Node | undefined): string =>
  node?.value ?? (node?.children ?? []).map(textOf).join('');

// The text of a code block, and whether it is a Mermaid diagram.
function mermaidOf(pre: Node | undefined): string | null {
  const code = pre?.children?.[0];
  const names = code?.properties?.className;
  if (!Array.isArray(names) || !names.includes('language-mermaid')) return null;
  return textOf(code).trim();
}

// A ```mermaid block is drawn as a picture; every other block shows as code, with Copy at its right.
const components: Components = {
  pre({ node, children, ...rest }) {
    const pre = node as Node | undefined;
    const diagram = mermaidOf(pre);
    if (diagram) return <MermaidPicture code={diagram} />;
    return (
      <div className="code-box">
        <pre {...rest}>{children}</pre>
        <CopyButton text={textOf(pre)} />
      </div>
    );
  },
};

// Copies the code. The last new line is left out, so a pasted command does not run at once.
function CopyButton({ text }: { text: string }) {
  const [shown, setShown] = useState('Copy');
  useEffect(() => {
    if (shown === 'Copy') return;
    const timer = setTimeout(() => setShown('Copy'), 1500);
    return () => clearTimeout(timer);
  }, [shown]);
  const copy = () =>
    navigator.clipboard.writeText(text.replace(/\n+$/, '')).then(
      () => setShown('Copied'),
      () => setShown('Not copied'),
    );
  return (
    <button type="button" className="copy-button" aria-label={shown} title={shown} onClick={copy}>
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor">
        {shown === 'Copied' ? (
          <path d="M3 8.5l3 3 7-7" strokeWidth="1.5" />
        ) : (
          <>
            <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
            <path d="M10.5 3.5v-1a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h1" />
          </>
        )}
      </svg>
    </button>
  );
}

// The agent writes Markdown. Rendered here; raw HTML in it is never run. Drawn again only when
// its text changes: a snapshot comes several times a second while an agent works.
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});

// A ```mermaid block, drawn as a picture. Shown as an image, so the page's style rule stays as it
// is. Until it is drawn, and when it cannot be, its text shows instead.
export function MermaidPicture({ code }: { code: string }) {
  const [svg, setSvg] = useState(() => drawnBefore(code) ?? null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    drawMermaid(code).then(
      (drawn) => live && setSvg(drawn),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [code]);
  if (svg) {
    const src = pictureSrc(svg);
    return (
      <div className="mermaid-box">
        <img className="mermaid-picture" alt="A diagram" src={src} />
      </div>
    );
  }
  return (
    <>
      <pre>
        <code>{code}</code>
      </pre>
      {failed && <p className="muted">This diagram could not be drawn, so its text shows.</p>}
    </>
  );
}

// The page's own look: VS Code puts vscode-dark or vscode-high-contrast on the body.
const isDark = () => /\bvscode-(dark|high-contrast)\b/.test(document.body.className);

let theme: string | null = null;
let count = 0;
// Drawn once per text and theme: a snapshot comes several times a second while an agent works.
const pictures = new Map<string, string>();

function ready(): string {
  const now = isDark() ? 'dark' : 'default';
  if (theme !== now) {
    mermaid.initialize({ startOnLoad: false, theme: now, ...MERMAID_STRICT });
    theme = now;
  }
  return now;
}

// As an image, an SVG 100% wide has no size of its own: it gets the size its viewBox says.
function sized(svg: string): string {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const root = doc.documentElement;
  const [, , width, height] = (root.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
  if (!width || !height) return svg;
  root.setAttribute('width', String(Math.ceil(width)));
  root.setAttribute('height', String(Math.ceil(height)));
  root.removeAttribute('style');
  return new XMLSerializer().serializeToString(root);
}

// A picture drawn before, so it shows at once and never flickers.
export const drawnBefore = (code: string): string | undefined =>
  pictures.get(`${ready()}\n${code}`);

// A Mermaid diagram as SVG text. It throws when the diagram does not parse.
export async function drawMermaid(code: string): Promise<string> {
  const key = `${ready()}\n${code}`;
  const done = pictures.get(key);
  if (done) return done;
  await mermaid.parse(code);
  const { svg } = await mermaid.render(`mermaid-${++count}`, code);
  const picture = sized(svg);
  pictures.set(key, picture);
  return picture;
}

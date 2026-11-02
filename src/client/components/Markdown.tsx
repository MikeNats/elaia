import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import mermaid from 'mermaid';
import { memo, useEffect, useState } from 'react';

type Node = {
  type: string;
  value?: string;
  children?: Node[];
  properties?: { className?: unknown };
};

// The text of a code block, and whether it is a Mermaid diagram.
function mermaidOf(pre: Node | undefined): string | null {
  const code = pre?.children?.[0];
  const names = code?.properties?.className;
  if (!Array.isArray(names) || !names.includes('language-mermaid')) return null;
  return (code?.children ?? [])
    .map((c) => c.value ?? '')
    .join('')
    .trim();
}

// A ```mermaid block is drawn as a picture; every other block shows as code.
const components: Components = {
  pre({ node, children, ...rest }) {
    const diagram = mermaidOf(node as Node | undefined);
    return diagram ? <MermaidPicture code={diagram} /> : <pre {...rest}>{children}</pre>;
  },
};

// The agent writes Markdown. Rendered here; raw HTML in it is never run. Drawn again only when
// its text changes: a snapshot comes several times a second while an agent works.
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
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
    const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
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
    // Strict: no script or click in a diagram runs. Plain SVG labels, as an image draws no HTML.
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: now,
      htmlLabels: false,
    });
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

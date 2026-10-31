import mermaid from 'mermaid';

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

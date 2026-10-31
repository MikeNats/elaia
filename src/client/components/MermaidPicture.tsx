import { useEffect, useState } from 'react';
import { drawMermaid, drawnBefore } from './drawMermaid';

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

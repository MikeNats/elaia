import { memo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { MermaidPicture } from './MermaidPicture';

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

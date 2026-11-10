// Strict: no script or click in a diagram runs. Plain SVG labels, as an image draws no HTML.
export const MERMAID_STRICT = { securityLevel: 'strict', htmlLabels: false } as const;

// A diagram is shown as an image: an SVG in an <img> runs no script, whatever the agent wrote.
export const pictureSrc = (svg: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

import remarkGfm from 'remark-gfm';

// The agent writes Markdown. No rehype-raw here: raw HTML in it shows as text and never runs.
export const REMARK_PLUGINS = [remarkGfm];

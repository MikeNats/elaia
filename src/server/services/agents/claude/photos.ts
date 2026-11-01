// A photo for Claude: its type and its base64 data.
export interface ClaudeImage {
  mediaType: string;
  data: string;
}

// Your words, then one block per photo.
const content = (text: string, images: ClaudeImage[]) => [
  { type: 'text', text },
  ...images.map((i) => ({
    type: 'image',
    source: { type: 'base64', media_type: i.mediaType, data: i.data },
  })),
];

// One message on stdin (--input-format stream-json), with or without photos: the shape Claude's
// own SDK sends.
export function userLine(text: string, images: ClaudeImage[] = []): string {
  const message = { role: 'user', content: content(text, images) };
  return `${JSON.stringify({ type: 'user', message, parent_tool_use_id: null, session_id: '' })}\n`;
}

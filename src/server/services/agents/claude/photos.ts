// A photo for Claude: its type and its base64 data.
export interface ClaudeImage {
  mediaType: string;
  data: string;
}

// One user message on stdin (--input-format stream-json): your words, then one block per photo.
export function imageInput(prompt: string, images: ClaudeImage[]): string {
  const content = [
    { type: 'text', text: prompt },
    ...images.map((i) => ({
      type: 'image',
      source: { type: 'base64', media_type: i.mediaType, data: i.data },
    })),
  ];
  return `${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`;
}

import { describe, expect, it } from 'vitest';
import { buildHtml, makeNonce } from '@/server/vscode/panels/html';

describe('panel html', () => {
  it('lets only our nonce-tagged bundle run', () => {
    const html = buildHtml({
      scriptUri: 'vscode-webview://x/main.js',
      styleUri: 'vscode-webview://x/main.css',
      cspSource: 'vscode-webview://x',
      nonce: 'abc123',
    });
    expect(html).toContain("script-src 'nonce-abc123'");
    expect(html).toContain('<script nonce="abc123" src="vscode-webview://x/main.js">');
    expect(html).not.toContain('unsafe-inline');
    expect(html).not.toContain('unsafe-eval');
  });

  it("tells the page where the store's photos are, next to the thread it shows", () => {
    const html = buildHtml({
      scriptUri: 'vscode-webview://x/main.js',
      styleUri: 'vscode-webview://x/main.css',
      cspSource: 'vscode-webview://x',
      nonce: 'abc123',
      uploadsUri: 'https://file.x/store/uploads?a="b"',
      thread: { project: '/p', thread: 'project' },
    });
    expect(html).toContain('data-uploads="https://file.x/store/uploads?a=&quot;b&quot;"');
    expect(html).toContain('data-thread=');
    expect(html).toContain('img-src vscode-webview://x data:');
  });

  it('makes a new nonce each time', () => {
    expect(makeNonce()).not.toBe(makeNonce());
  });
});

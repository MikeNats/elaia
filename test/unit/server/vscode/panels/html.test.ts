import { describe, expect, it, vi } from 'vitest';
import { buildHtml, elsewhereHtml, makeNonce } from '@/server/vscode/panels/elaiaTab';

vi.mock('vscode', () => ({}));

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

  it("tells the page where the store's photos are", () => {
    const html = buildHtml({
      scriptUri: 'vscode-webview://x/main.js',
      styleUri: 'vscode-webview://x/main.css',
      cspSource: 'vscode-webview://x',
      nonce: 'abc123',
      uploadsUri: 'https://file.x/store/uploads?a="b"',
    });
    expect(html).toContain('data-uploads="https://file.x/store/uploads?a=&quot;b&quot;"');
    expect(html).toContain('img-src vscode-webview://x data:');
  });

  it('a window that does not hold Elaia gets one line, and nothing that can run', () => {
    const html = elsewhereHtml();
    expect(html).toContain('<p>Elaia is open in another window.</p>');
    expect(html).toContain("default-src 'none'");
    expect(html).not.toContain('<script');
  });

  it('makes a new nonce each time', () => {
    expect(makeNonce()).not.toBe(makeNonce());
  });
});

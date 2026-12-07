import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The Marketplace shows README.md with no repo behind it (vsce runs with
// --no-rewrite-relative-links): a short path there is a broken image or link.
describe('README.md on the Marketplace', () => {
  const readme = readFileSync('README.md', 'utf8');

  it('every image and link is a full address, or a place on the same page', () => {
    const srcs = [...readme.matchAll(/src="([^"]+)"/g)].map((m) => m[1] ?? '');
    const links = [...readme.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1] ?? '');
    const short = [...srcs, ...links].filter((u) => !/^(https:\/\/|#|mailto:)/.test(u));
    expect(short).toEqual([]);
  });

  it('no SVG image: the Marketplace refuses SVGs from other sites', () => {
    expect(readme).not.toMatch(/src="[^"]+\.svg"/);
  });
});

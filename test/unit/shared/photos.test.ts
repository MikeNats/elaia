import { describe, expect, it } from 'vitest';
import { ToServerSchema } from '@/shared';

const ref = { project: '/repos/x', thread: 'project' };
const photo = (over: object = {}) => ({
  name: 'shot.png',
  mediaType: 'image/png',
  data: 'AAAA',
  ...over,
});
const send = (text: string, images?: object[]) =>
  ToServerSchema.safeParse({ type: 'send', ...ref, text, ...(images ? { images } : {}) }).success;

describe('a message with photos', () => {
  it('takes up to 5 photos, with or without words', () => {
    expect(send('look', [photo()])).toBe(true);
    expect(
      send(
        '',
        Array.from({ length: 5 }, () => photo()),
      ),
    ).toBe(true);
    expect(send('', [photo({ mediaType: 'image/webp' }), photo({ mediaType: 'image/jpeg' })])).toBe(
      true,
    );
  });

  it('refuses a 6th photo, one too big, or one of another type', () => {
    expect(
      send(
        'look',
        Array.from({ length: 6 }, () => photo()),
      ),
    ).toBe(false);
    expect(send('look', [photo({ data: 'A'.repeat(7_000_001) })])).toBe(false);
    expect(send('look', [photo({ data: 'A'.repeat(7_000_000) })])).toBe(true);
    expect(send('look', [photo({ mediaType: 'image/svg+xml' })])).toBe(false);
    expect(send('look', [photo({ path: '/etc/passwd' })])).toBe(false);
  });

  it('refuses a message with no words and no photos', () => {
    expect(send('')).toBe(false);
    expect(send('', [])).toBe(false);
    expect(send('hi')).toBe(true);
  });
});

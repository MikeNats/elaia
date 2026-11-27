import { describe, expect, it } from 'vitest';
import { MEMORY_TOOLS } from '@/server/services/memory/installElaiaCommand';

describe('MEMORY_TOOLS', () => {
  it('lets a chat run elaia map make, save and read without asking', () => {
    expect(MEMORY_TOOLS).toEqual(
      expect.arrayContaining([
        'Bash(elaia map make:*)',
        'Bash(elaia map save:*)',
        'Bash(elaia map read:*)',
      ]),
    );
  });
});

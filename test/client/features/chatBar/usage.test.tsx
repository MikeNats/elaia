import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { UsageBar } from '@/client/features/chatBar/UsageBar';
import type { ScreenState } from '@/shared';

afterEach(cleanup);

type Usage = NonNullable<ScreenState['usage']>;
const usage = (over: Partial<Usage> = {}): Usage => ({
  limits: [
    {
      provider: 'Claude',
      at: new Date().toISOString(),
      windows: [{ id: 'five_hour', label: 'Session (5h)', used: 0.6, resetsAt: null }],
    },
  ],
  spent: { session: 0, week: 0 },
  ...over,
});

describe('UsageBar', () => {
  it('shows the limits as reported, with no button', () => {
    render(<UsageBar usage={usage()} />);
    expect(screen.getByText('Session (5h)')).toBeTruthy();
    expect(screen.getByText('60%')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says they come with the next reply, before any is reported', () => {
    render(<UsageBar usage={usage({ limits: [] })} />);
    expect(screen.getByText(/They show after the next reply/)).toBeTruthy();
  });
});

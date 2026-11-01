import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Sidebar } from '@/client/pages/Sidebar';

afterEach(cleanup);

describe('the sidebar', () => {
  it('shows an error from a tree button, until you dismiss it', () => {
    render(<Sidebar />);
    expect(screen.queryByText('That did not work.')).toBeNull();
    const message = new MessageEvent('message', {
      data: { type: 'error', text: 'That did not work.' },
    });
    act(() => void window.dispatchEvent(message));
    expect(screen.getByText('That did not work.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText('That did not work.')).toBeNull();
  });
});

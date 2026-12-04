import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ToClient } from '@/shared';
import { useVoice, VoiceButton, VoiceNote } from '@/client/features/write/Voice';

const ref = { project: '/p', thread: 'project' };
afterEach(cleanup);

function Box({ post, onText }: { post: (m: unknown) => void; onText: (t: string) => void }) {
  const voice = useVoice(ref, post, onText);
  return (
    <>
      <VoiceButton voice={voice} />
      <VoiceNote voice={voice} />
    </>
  );
}

const hear = (m: ToClient) =>
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data: m }));
  });

describe('the 🎤 button', () => {
  it('press starts, press again stops; the words it heard go to the box', () => {
    const post = vi.fn();
    const onText = vi.fn();
    render(<Box post={post} onText={onText} />);
    const mic = screen.getByRole('button', { name: 'Speak' });
    expect(mic.getAttribute('title')).toContain('press, talk, press again');
    fireEvent.click(mic);
    expect(post).toHaveBeenLastCalledWith({ type: 'voice-start', ...ref });
    hear({ type: 'voice', ref, state: 'listening' });
    const stop = screen.getByRole('button', { name: 'Stop listening' });
    expect(stop.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(stop);
    expect(post).toHaveBeenLastCalledWith({ type: 'voice-stop', ...ref });
    hear({ type: 'voice', ref, state: 'idle', text: 'Add a hover label' });
    expect(onText).toHaveBeenCalledWith('Add a hover label');
  });

  it("another chat's words never reach this box", () => {
    const onText = vi.fn();
    render(<Box post={vi.fn()} onText={onText} />);
    hear({ type: 'voice', ref: { ...ref, thread: 'other' }, state: 'idle', text: 'no' });
    expect(onText).not.toHaveBeenCalled();
  });

  it('no model yet: it says so, and the download goes only on your click', () => {
    const post = vi.fn();
    render(<Box post={post} onText={vi.fn()} />);
    hear({ type: 'voice', ref, state: 'needs-model', says: 'The speech model is not here.' });
    expect(screen.getByText('The speech model is not here.')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Download it (148 MB)' }));
    expect(post).toHaveBeenCalledWith({ type: 'voice-model', ...ref });
  });
});

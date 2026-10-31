import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InspectView } from '@/shared';
import { InspectBar } from '@/client/features/inspect/InspectBar';
import { LineComments } from '@/client/features/inspect/InspectLine';
import { inspectWords, type InspectNav } from '@/client/features/inspect/useInspect';

afterEach(cleanup);

const view = (over: Partial<InspectView> = {}): InspectView => ({
  on: true,
  files: [],
  latest: null,
  moments: [],
  comments: [],
  map: null,
  now: null,
  working: false,
  canPause: false,
  paused: false,
  nextPause: false,
  problem: null,
  ...over,
});
// A Build whose coder runs as the chat's own helper.
const coding = { working: true, canPause: true };
const nav: InspectNav = {
  at: null,
  count: 0,
  file: null,
  setFile: () => undefined,
  back: () => undefined,
  live: () => undefined,
};
const button = (name: RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;

describe("Inspect's buttons act on the chat's own Build", () => {
  it('no Build running: Pause, Continue and Next do nothing', () => {
    render(<InspectBar view={view()} nav={nav} control={() => undefined} />);
    expect(button(/Pause/).disabled).toBe(true);
    expect(button(/Continue/).disabled).toBe(true);
    expect(button(/Next/).disabled).toBe(true);
  });

  it('a Build running: Pause; paused: Continue and Next', () => {
    const control = vi.fn();
    const shown = render(<InspectBar view={view(coding)} nav={nav} control={control} />);
    expect(button(/Continue/).disabled).toBe(true);
    fireEvent.click(button(/Pause/));
    expect(control).toHaveBeenCalledWith('pause');
    shown.rerender(
      <InspectBar view={view({ ...coding, paused: true })} nav={nav} control={control} />,
    );
    expect(button(/Pause/).disabled).toBe(true);
    fireEvent.click(button(/Continue/));
    expect(control).toHaveBeenLastCalledWith('continue');
    fireEvent.click(button(/Next/));
    expect(control).toHaveBeenLastCalledWith('next');
  });

  it('typed pause acts only while a Build runs; else it is a plain message', () => {
    const control = vi.fn();
    expect(inspectWords(view(), nav, control)('pause')).toBe(false);
    expect(control).not.toHaveBeenCalled();
    expect(inspectWords(view(coding), nav, control)('pause')).toBe(true);
    expect(control).toHaveBeenCalledWith('pause');
  });
});

describe('comments on a code line', () => {
  it('an old Tell-coder comment still shows, and only Ask is offered', () => {
    const old = {
      at: '2026-10-22T10:00:00Z',
      file: 'a.ts',
      line: 3,
      text: 'use a map',
      mode: 'tell' as const,
      sent: false,
    };
    render(<LineComments comments={[old]} open send={() => undefined} close={() => undefined} />);
    expect(screen.getByText('Not sent to the coder.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Tell coder' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Ask' })).toBeTruthy();
  });

  it('a question whose turn ended with no answer says so, not "answering"', () => {
    const asked = { at: 'x', file: 'a.ts', line: 3, text: 'why?', mode: 'ask' as const };
    const comments = [asked, { ...asked, at: 'y', noAnswer: true }];
    render(
      <LineComments
        comments={comments}
        open={false}
        send={() => undefined}
        close={() => undefined}
      />,
    );
    expect(screen.getAllByText('Inspect is answering…')).toHaveLength(1);
    expect(screen.getAllByText('No answer. Ask again.')).toHaveLength(1);
  });
});

describe("a Build whose coder is not the chat's own helper (it runs inside one command)", () => {
  it("no Pause, the bar says why, and typed pause goes to Elaia (one plain line), not Inspect's AI", () => {
    const control = vi.fn();
    render(<InspectBar view={view({ working: true })} nav={nav} control={control} />);
    expect(button(/Pause/).disabled).toBe(true);
    expect(screen.getByText(/Pause only when the coder runs as this chat's helper/)).toBeTruthy();
    expect(inspectWords(view({ working: true }), nav, control)('pause')).toBe(true);
    expect(control).toHaveBeenCalledWith('pause');
  });
});

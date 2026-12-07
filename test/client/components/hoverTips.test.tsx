import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { startHoverTips } from '@/client/components/hoverTips';

let stop: () => void;
const tip = () => document.querySelector('.hover-tip') as HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<button title="Start a fresh agent">Clear</button><span>x</span>';
  stop = startHoverTips();
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});

describe("Elaia's own hover text", () => {
  it('a title shows in a box after a short wait, and goes when the mouse leaves', () => {
    const button = document.querySelector('button') as HTMLElement;
    fireEvent.mouseOver(button);
    expect(tip().hidden).toBe(true);
    vi.advanceTimersByTime(400);
    expect(tip().hidden).toBe(false);
    expect(tip().textContent).toBe('Start a fresh agent');
    // The browser's own box never shows too.
    expect(button.getAttribute('title')).toBeNull();
    fireEvent.mouseOut(button, { relatedTarget: document.querySelector('span') });
    expect(tip().hidden).toBe(true);
  });

  it('a click hides it; a title that changed later is the one shown next time', () => {
    const button = document.querySelector('button') as HTMLElement;
    fireEvent.mouseOver(button);
    vi.advanceTimersByTime(400);
    fireEvent.mouseDown(button);
    expect(tip().hidden).toBe(true);
    fireEvent.mouseOut(button, { relatedTarget: document.querySelector('span') });
    button.setAttribute('title', 'Clear waits until the agent stops.');
    fireEvent.mouseOver(button);
    vi.advanceTimersByTime(400);
    expect(tip().textContent).toBe('Clear waits until the agent stops.');
  });

  it('an icon named only by its title keeps that name for screen readers', () => {
    document.body.insertAdjacentHTML('beforeend', '<span id="i" title="Settings"></span>');
    fireEvent.mouseOver(document.getElementById('i') as HTMLElement);
    expect(document.getElementById('i')?.getAttribute('aria-label')).toBe('Settings');
  });
});

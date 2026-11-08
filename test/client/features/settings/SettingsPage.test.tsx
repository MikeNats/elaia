import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsPage } from '@/client/features/settings/SettingsPage';
import type { ProjectState } from '@/shared';

afterEach(cleanup);

const project: ProjectState = {
  path: '/r/shop',
  name: 'shop',
  tickets: [],
  tokens: [],
  chatTokens: {},
  epics: [],
  error: null,
  settings: [
    { key: 'loop', label: 'Stop for your OK?', kind: 'choice', options: ['in', 'on'], value: 'in' },
    { key: 'checksCmd', label: 'Checks command', kind: 'command', value: 'npm test' },
  ],
};

describe('Settings page', () => {
  it('saves one changed setting, and warns that commands run on the Mac', () => {
    const post = vi.fn();
    render(<SettingsPage project={project} post={post} />);
    expect(screen.getByText('⚠️ These run on your Mac for every ticket.')).toBeTruthy();
    const save = () => screen.getAllByRole('button', { name: 'Save' })[0]!;
    expect(save().hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByLabelText('Stop for your OK?'), { target: { value: 'on' } });
    fireEvent.click(save());
    expect(post).toHaveBeenCalledWith({
      type: 'set-setting',
      project: '/r/shop',
      key: 'loop',
      value: 'on',
    });
  });

  it('opens VS Code settings for Elaia itself', () => {
    const post = vi.fn();
    render(<SettingsPage project={project} post={post} />);
    fireEvent.click(screen.getByRole('button', { name: "Elaia's own settings" }));
    expect(post).toHaveBeenCalledWith({ type: 'open-elaia-settings' });
  });

  it('Debug mode: shows its state, and a click saves the other one', () => {
    const post = vi.fn();
    render(<SettingsPage project={project} post={post} debugMode={false} />);
    const box = screen.getByLabelText('Debug mode') as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    expect(post).toHaveBeenCalledWith({ type: 'set-debug-mode', on: true });
    cleanup();
    render(<SettingsPage project={project} post={post} debugMode />);
    expect((screen.getByLabelText('Debug mode') as HTMLInputElement).checked).toBe(true);
  });
});

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LiveAgent, ChatLine } from '@/shared';
import { MessageBox } from '@/client/features/write/MessageBox';
import { Chat } from '@/client/features/chat/Chat';
import { barOf, type ChatBarInfo } from '@/client/features/chatBar/barInfo';

afterEach(() => {
  cleanup();
  document.getElementById('root')?.remove();
});
const ref = { project: '/p', thread: 'project' };

const claude: ChatBarInfo = {
  models: [
    { id: 'default', label: 'Default' },
    { id: 'opus', label: 'Opus' },
    { id: 'haiku', label: 'Haiku' },
  ],
  efforts: [
    { id: 'default', label: 'Default' },
    { id: 'high', label: 'High' },
    { id: 'xhigh', label: 'Extra high' },
  ],
  model: 'default',
  effort: 'default',
  modelName: null,
  commands: ['review', 'compact', 'context'],
  agents: [],
  permissions: 'auto',
  commit: 'commit',
};
const commandAgent: ChatBarInfo = {
  ...claude,
  models: [],
  efforts: [],
  commands: null,
};
const agent = (about: string): LiveAgent => ({
  about,
  doing: 'reading',
  startedAt: '2026-10-22T10:00:00Z',
  steps: [],
  task: '',
});

function box(bar: ChatBarInfo = claude, post = vi.fn()) {
  render(<MessageBox threadRef={ref} busy={false} bar={bar} post={post} />);
  return post;
}
// The agents pill: its words, whether its dot is lit, and the names on hover.
const pill = () => document.querySelector('.bar-agents') as HTMLElement;
const textbox = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const fileInput = () => document.querySelector('input[type="file"]') as HTMLInputElement;
const png = (name = 'shot.png', type = 'image/png') => new File(['fake png'], name, { type });
const addFiles = (files: File[]) => fireEvent.change(fileInput(), { target: { files } });

describe('the chat bar', () => {
  it('for Claude: +, /, the agents and the model pill, under a 2-row box', () => {
    box();
    expect(screen.getByRole('button', { name: 'Add photos' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Commands' })).toBeTruthy();
    expect(pill().textContent).toBe('● 0 agents');
    expect(screen.getByRole('button', { name: 'Default' })).toBeTruthy();
    expect(textbox().rows).toBe(2);
    expect(screen.queryByText(/^Model$/)).toBeNull();
    expect(fileInput().accept).toBe('image/png,image/jpeg,image/gif,image/webp');
    expect(fileInput().multiple).toBe(true);
  });

  it('for a command agent: no / and no model pill', () => {
    box(commandAgent);
    expect(screen.getByRole('button', { name: 'Add photos' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Commands' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Default' })).toBeNull();
    expect(pill().textContent).toBe('● 0 agents');
  });

  it('counts the agents of this chat, the dot lit when some run, their names on hover', () => {
    const { rerender } = render(
      <MessageBox threadRef={ref} busy={false} bar={claude} post={vi.fn()} />,
    );
    expect(pill().textContent).toBe('● 0 agents');
    expect(pill().className).not.toContain('lit');
    rerender(
      <MessageBox
        threadRef={ref}
        busy={false}
        bar={{ ...claude, agents: [agent('Explore')] }}
        post={vi.fn()}
      />,
    );
    expect(pill().textContent).toBe('● 1 agent');
    expect(pill().className).toContain('lit');
    const three = [agent('Explore'), agent('Plan'), agent('Review')];
    rerender(
      <MessageBox threadRef={ref} busy={false} bar={{ ...claude, agents: three }} post={vi.fn()} />,
    );
    expect(pill().textContent).toBe('● 3 agents');
    expect(pill().getAttribute('title')).toBe('Explore\nPlan\nReview');
  });
});

describe('the / menu', () => {
  it('lists the commands, filters as you type, and a click starts the box with /name', () => {
    box();
    fireEvent.change(textbox(), { target: { value: 'please' } });
    fireEvent.click(screen.getByRole('button', { name: 'Commands' }));
    expect(screen.getByRole('button', { name: '/review' })).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('Type to filter'), { target: { value: 'co' } });
    expect(screen.queryByRole('button', { name: '/review' })).toBeNull();
    expect(screen.getByRole('button', { name: '/context' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '/compact' }));
    expect(textbox().value).toBe('/compact please');
    expect(screen.queryByRole('button', { name: '/context' })).toBeNull();
  });

  it('is greyed with no list yet, and says why', () => {
    box({ ...claude, commands: null });
    const slash = screen.getByRole('button', { name: 'Commands' });
    expect(slash.getAttribute('aria-disabled')).toBe('true');
    expect(slash.getAttribute('title')).toBe('Send a first message to load the commands.');
    fireEvent.click(slash);
    expect(screen.queryByPlaceholderText('Type to filter')).toBeNull();
  });
});

describe('the model pill', () => {
  it('shows the real model and the effort; Default effort shows no word', () => {
    const { rerender } = render(
      <MessageBox
        threadRef={ref}
        busy={false}
        bar={{ ...claude, model: 'haiku' }}
        post={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Haiku' })).toBeTruthy();
    const real = { ...claude, model: 'opus', modelName: 'Opus 5.5', effort: 'xhigh' };
    rerender(<MessageBox threadRef={ref} busy={false} bar={real} post={vi.fn()} />);
    const pill = screen.getByTitle('Model and effort for this chat');
    expect(within(pill).getByText('Opus 5.5')).toBeTruthy();
    expect(within(pill).getByText('Extra high')).toBeTruthy();
  });

  it('opens a menu with Model and Effort, and each pick goes to the host', () => {
    const post = box();
    fireEvent.click(screen.getByTitle('Model and effort for this chat'));
    const menu = screen.getByRole('menu');
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'Opus' }));
    expect(post).toHaveBeenCalledWith({ type: 'set-model', ...ref, model: 'opus' });
    fireEvent.click(screen.getByTitle('Model and effort for this chat'));
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitemradio', { name: 'High' }));
    expect(post).toHaveBeenCalledWith({ type: 'set-effort', ...ref, effort: 'high' });
  });
});

describe('photos', () => {
  it('+ adds photos as chips; ✕ takes one away', async () => {
    box();
    addFiles([png('shot.png'), png('ui.jpg', 'image/jpeg')]);
    expect(await screen.findByText('shot.png')).toBeTruthy();
    expect(screen.getByText('ui.jpg')).toBeTruthy();
    expect(document.querySelectorAll('.photo-chip img')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Remove shot.png' }));
    expect(screen.queryByText('shot.png')).toBeNull();
    expect(screen.getByText('ui.jpg')).toBeTruthy();
  });

  it('refuses a 6th photo, and says why', async () => {
    box();
    addFiles([1, 2, 3, 4, 5].map((n) => png(`p${n}.png`)));
    expect(await screen.findByText('p5.png')).toBeTruthy();
    addFiles([png('p6.png')]);
    expect(await screen.findByText('At most 5 photos in one message.')).toBeTruthy();
    expect(screen.queryByText('p6.png')).toBeNull();
  });

  it('refuses a photo over 5 MB, and a file that is not an image', async () => {
    box();
    const big = png('big.png');
    Object.defineProperty(big, 'size', { value: 5 * 1024 * 1024 + 1 });
    addFiles([big]);
    expect(await screen.findByText('big.png is over 5 MB.')).toBeTruthy();
    addFiles([new File(['x'], 'notes.txt', { type: 'text/plain' })]);
    expect(
      await screen.findByText('notes.txt is not a png, jpeg, gif or webp image.'),
    ).toBeTruthy();
    expect(document.querySelectorAll('.photo-chip')).toHaveLength(0);
  });

  it('pasting an image into the box adds it', async () => {
    box();
    fireEvent.paste(textbox(), { clipboardData: { files: [png('pasted.png')] } });
    expect(await screen.findByText('pasted.png')).toBeTruthy();
  });

  it('sends the photos with the words, or alone, and clears the box', async () => {
    const post = box();
    addFiles([png('shot.png')]);
    await screen.findByText('shot.png');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    const data = btoa('fake png');
    expect(post).toHaveBeenCalledWith({
      type: 'send',
      ...ref,
      text: '',
      images: [{ name: 'shot.png', mediaType: 'image/png', data }],
    });
    expect(screen.queryByText('shot.png')).toBeNull();
    fireEvent.change(textbox(), { target: { value: 'just words' } });
    fireEvent.keyDown(textbox(), { key: 'Enter' });
    expect(post).toHaveBeenLastCalledWith({ type: 'send', ...ref, text: 'just words' });
  });
});

describe('your message with photos', () => {
  it('shows small thumbnails from the store', () => {
    const root = document.createElement('div');
    root.id = 'root';
    root.dataset.uploads = 'https://webview.test/store/uploads';
    document.body.append(root);
    const entry: ChatLine = {
      at: '2026-10-22T10:00:00Z',
      kind: 'you',
      text: 'look',
      shown: true,
      source: 'chat',
      images: ['uploads/p-1/project/1-0.png', 'uploads/p-1/project/1-1.jpg'],
    };
    render(
      <Chat
        title="t"
        threadRef={ref}
        entries={[entry]}
        agentName="Claude"
        busy={false}
        post={vi.fn()}
      />,
    );
    const imgs = [...document.querySelectorAll('.message-photos img')].map((i) =>
      i.getAttribute('src'),
    );
    expect(imgs).toEqual([
      'https://webview.test/store/uploads/p-1/project/1-0.png',
      'https://webview.test/store/uploads/p-1/project/1-1.jpg',
    ]);
  });
});

describe('the permissions pill', () => {
  it('shows Auto or Ask, says what each means, and a pick sets it for every chat', () => {
    const post = vi.fn();
    const { rerender } = render(
      <MessageBox threadRef={ref} busy={false} bar={claude} post={post} />,
    );
    const pill = screen.getByRole('button', { name: 'Auto' });
    expect(pill.getAttribute('title')).toContain('Agents run commands without asking.');
    expect(pill.getAttribute('title')).toContain('This is not a sandbox.');
    expect(pill.getAttribute('title')).toContain(
      'A card asks you before a command outside your allow list.',
    );
    fireEvent.click(pill);
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitemradio', { name: 'Ask' }));
    expect(post).toHaveBeenCalledWith({ type: 'set-permissions', mode: 'ask' });
    expect(screen.queryByRole('menu')).toBeNull();
    rerender(
      <MessageBox
        threadRef={ref}
        busy={false}
        bar={{ ...claude, permissions: 'ask' }}
        post={post}
      />,
    );
    expect(screen.getByRole('button', { name: 'Ask' })).toBeTruthy();
  });
});

describe('the commit pill', () => {
  it('shows Commit, and a pick of No commit goes to the host for this chat', () => {
    const post = box();
    expect(screen.queryByRole('button', { name: 'Commit all now' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Commit' }));
    const menu = screen.getByRole('menu');
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'No commit' }));
    expect(post).toHaveBeenCalledWith({ type: 'set-commit', ...ref, commit: 'no-commit' });
  });

  it('with No commit: the bar shows Commit all now, which asks for that one turn', () => {
    const post = box({ ...claude, commit: 'no-commit' });
    expect(screen.getByRole('button', { name: 'No commit' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Commit all now' }));
    expect(post).toHaveBeenCalledWith({ type: 'commit-now', ...ref });
  });

  it('shows for every agent, the permissions pill too', () => {
    box({ ...commandAgent, commit: 'no-commit' });
    expect(screen.getByRole('button', { name: 'No commit' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Commit all now' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Auto' })).toBeTruthy();
  });
});

describe('the bar info', () => {
  it('takes permissions from the snapshot and the commit choice per chat', () => {
    const snapshot = { projects: [], agentName: 'Claude', busy: [] };
    expect(barOf(snapshot, ref)).toMatchObject({ permissions: 'auto', commit: 'commit' });
    const picked = {
      ...snapshot,
      permissions: 'ask' as const,
      chosenCommits: { '/p::project': 'no-commit' as const },
    };
    expect(barOf(picked, ref)).toMatchObject({ permissions: 'ask', commit: 'no-commit' });
    expect(barOf(picked, { project: '/p', thread: 't1' }).commit).toBe('commit');
  });
});

describe('typing / in the box', () => {
  const typed = () => document.querySelector('.slash-typed') as HTMLElement | null;

  it('shows the commands as you type; a click picks one', () => {
    box();
    fireEvent.change(textbox(), { target: { value: '/re' } });
    expect(
      within(typed()!)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['/review']);
    fireEvent.click(within(typed()!).getByText('/review'));
    expect(textbox().value).toBe('/review ');
    expect(typed()).toBeNull();
  });

  it('no list for words, or once the command has a space after it', () => {
    box();
    fireEvent.change(textbox(), { target: { value: 'review this' } });
    expect(typed()).toBeNull();
    fireEvent.change(textbox(), { target: { value: '/review now' } });
    expect(typed()).toBeNull();
  });
});

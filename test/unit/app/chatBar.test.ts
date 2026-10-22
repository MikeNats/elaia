import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/app';
import { PROJECT_THREAD, threadKey, type Snapshot, type ToWebview } from '@/shared';
import { createStore } from '@/store';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

let project: string;
let settings: Settings;
let posted: ToWebview[];
let fake: ReturnType<typeof fakePlugin>;
let claude: ReturnType<typeof fakeClaude>;

const main = () => ({ project, thread: PROJECT_THREAD });
const png = {
  name: 'shot.png',
  mediaType: 'image/png' as const,
  data: Buffer.from('fake png').toString('base64'),
};
const yours = (a: App, thread = PROJECT_THREAD) =>
  a.store.threads.read({ project, thread }).filter((e) => e.kind === 'you');
// What a claude call was sent: the one stream-json line, read back.
type Sent = { message: { content: { type: string; text?: string; source?: unknown }[] } };
const sentOf = (n: number): Sent => JSON.parse(claude.calls()[n]?.stdin ?? '{}') as Sent;
const lastSnapshot = (): Snapshot | undefined => {
  const snap = posted.filter((m) => m.type === 'snapshot').at(-1);
  return snap?.type === 'snapshot' ? snap.snapshot : undefined;
};

async function ready(): Promise<App> {
  const mine = posted;
  const a = createApp({
    store: withPlugin(
      createStore(mkdtempSync(path.join(tmpdir(), 'elaia-bar-store-'))),
      fake.plugin,
    ),
    settings: () => settings,
    post: (m) => mine.push(m),
    notify: () => undefined,
    isLeader: () => true,
    now: () => '2026-10-22T10:00:00Z',
  });
  await a.addProject(project);
  await a.useTool(project, 'faketool');
  return a;
}

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-bar-project-')));
  posted = [];
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  fake.answer('tickets', [makeTicket()]);
  claude = fakeClaude('turn');
  settings = {
    plugins: [],
    platform: 'claude',
    agent: 'claude',
    claudePath: FAKE_CLAUDE,
    agentCommand: '',
    permissionMode: 'acceptEdits',
    allowedTools: [],
    autoAdvance: false,
  };
});

describe('chat bar: what the agent says about itself', { timeout: 30_000 }, () => {
  it("keeps Claude's commands per project and its real model per chat", async () => {
    const a = await ready();
    expect(lastSnapshot()?.slashCommands).toEqual({});
    await a.send(main(), 'hello');
    expect(lastSnapshot()?.slashCommands).toEqual({ [project]: ['review', 'compact'] });
    expect(lastSnapshot()?.modelNames).toEqual({ [threadKey(main())]: 'Opus 4.6' });
  });

  it('a new model pick drops the old real name until the next turn tells it', async () => {
    const a = await ready();
    await a.send(main(), 'hello');
    expect(lastSnapshot()?.modelNames).toEqual({ [threadKey(main())]: 'Opus 4.6' });
    a.setModel(main(), 'haiku');
    expect(a.store.models.get(main())).toBe('haiku');
    expect(lastSnapshot()?.modelNames).toEqual({});
    expect(lastSnapshot()?.chosenModels).toEqual({ [threadKey(main())]: 'haiku' });
  });

  it('sends the model and effort picked for the chat', async () => {
    const a = await ready();
    a.store.models.set(main(), 'sonnet');
    a.store.efforts.set(main(), 'xhigh');
    await a.send(main(), 'hello');
    const args = claude.calls()[0]?.args.join(' ') ?? '';
    expect(args).toContain('--model sonnet');
    expect(args).toContain('--effort xhigh');
    expect(lastSnapshot()?.chosenEfforts).toEqual({ [threadKey(main())]: 'xhigh' });
  });

  it('a command agent has no efforts', async () => {
    settings = { ...settings, agent: 'command', agentCommand: 'cat > /dev/null; echo hi' };
    await ready();
    expect(lastSnapshot()?.efforts).toEqual([]);
  });
});

describe('chat bar: photos', { timeout: 30_000 }, () => {
  it('your line keeps its photos, and Claude gets them as real images', async () => {
    const a = await ready();
    await a.send(main(), 'what is this?', [png]);
    const mine = yours(a).at(-1);
    expect(mine?.text).toBe('what is this?');
    expect(mine?.images).toHaveLength(1);
    expect(mine?.images?.[0]).toMatch(/^uploads\/.+\.png$/);
    expect(a.store.uploads.base64(mine?.images?.[0] ?? '')).toBe(png.data);
    expect(yours(a).filter((e) => e.text === 'what is this?')).toHaveLength(1);
    expect(claude.calls()[0]?.args.join(' ')).toContain('--input-format stream-json');
    const [words, image] = sentOf(0).message.content;
    expect(words?.text).toContain('what is this?');
    expect(image).toEqual({
      type: 'image',
      source: { type: 'base64', media_type: 'image/png', data: png.data },
    });
  });

  it('photos and no words: the words are "See the photo." or "See the photos."', async () => {
    const a = await ready();
    await a.send(main(), '', [png]);
    expect(yours(a).at(-1)?.text).toBe('See the photo.');
    await a.send(main(), '  ', [png, png]);
    expect(yours(a).at(-1)?.text).toBe('See the photos.');
    expect(sentOf(1).message.content.filter((c) => c.type === 'image')).toHaveLength(2);
  });

  it('a message sent while the chat is busy waits with its photos', async () => {
    claude.slow(300);
    const a = await ready();
    const one = a.send(main(), 'one');
    await new Promise((r) => setTimeout(r, 40));
    const two = a.send(main(), 'two', [png]);
    await Promise.all([one, two]);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(2));
    expect(claude.calls()[0]?.args).not.toContain('--input-format');
    expect(sentOf(1).message.content[1]?.type).toBe('image');
    expect(yours(a).filter((e) => e.text === 'two')).toHaveLength(1);
    expect(yours(a).find((e) => e.text === 'two')?.images).toHaveLength(1);
  });

  it('a message held for Trust keeps its photos, and runs with them after Trust', async () => {
    writeFileSync(path.join(project, '.mcp.json'), '{"mcpServers":{"db":{"command":"npx db"}}}');
    const a = await ready();
    await a.send(main(), 'look', [png]);
    expect(claude.calls()).toHaveLength(0);
    const card = a.store.threads
      .read(main())
      .findLast((e) => e.actions?.some((x) => x.kind === 'trust'));
    const hash = card?.actions?.find((x) => x.kind === 'trust')?.value ?? '';
    await a.trust(project, hash);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1), { timeout: 3_000 });
    expect(sentOf(0).message.content[1]?.type).toBe('image');
    expect(yours(a).filter((e) => e.text === 'look')).toHaveLength(1);
    expect(yours(a).find((e) => e.text === 'look')?.images).toHaveLength(1);
  });

  it('words with photos never press a card: they go to the agent', async () => {
    const choices = [
      { id: 'keep', label: 'Keep' },
      { id: 'change', label: 'Change it' },
    ];
    fake.answer('setup-next', {
      said: [],
      step: { kind: 'ask', id: 'guardrails', text: 'Guardrails?', choices },
    });
    const a = await ready();
    await a.send(main(), 'keep!', [png]);
    expect(fake.calls().filter((c) => c.tool === 'setup-answer')).toEqual([]);
    expect(claude.calls()).toHaveLength(1);
    expect(sentOf(0).message.content[1]?.type).toBe('image');
    expect(yours(a).filter((e) => e.text === 'keep!')).toHaveLength(1);
  });

  it('a step word with photos in a ticket chat goes to the agent too', async () => {
    const a = await ready();
    const ticket = '2026-10-13-add-csv-export';
    await a.send({ project, thread: ticket }, 'next', [png]);
    expect(claude.calls()).toHaveLength(1);
    expect(yours(a, ticket).at(-1)?.images).toHaveLength(1);
  });

  it('a command agent gets the photo paths in its prompt', async () => {
    settings = { ...settings, agent: 'command', agentCommand: 'cat' };
    const a = await ready();
    await a.send(main(), 'look', [png]);
    const answer = a.store.threads.read(main()).findLast((e) => e.kind === 'agent')?.text ?? '';
    const file = yours(a).at(-1)?.images?.[0] ?? 'none';
    expect(answer).toContain('Attached images:');
    expect(answer).toContain(a.store.uploads.abs(file));
  });
});

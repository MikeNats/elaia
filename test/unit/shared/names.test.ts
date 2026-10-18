import { describe, expect, it } from 'vitest';
import { isSafeName, isThreadName, TicketSchema, ToHostSchema } from '@/shared';
import { makeTicket } from '../../support/ticket';

describe('safe names', () => {
  it.each(['project', 'publish-polish', '2026-10-17-safety-checks-where-data-comes-in', 'v1.2'])(
    'accepts %s',
    (name) => expect(isSafeName(name)).toBe(true),
  );
  it.each(['', '--force', '-x', '../../y', 'a/b', '..', 'a..b', 'a b', 'x'.repeat(201)])(
    'refuses %j',
    (name) => expect(isSafeName(name)).toBe(false),
  );
});

describe('thread names', () => {
  it.each([
    'project',
    'epic-publish-polish',
    '2026-10-17-safety-checks-where-data-comes-in',
    'todo-publish-polish~chat-queue',
  ])('accepts %s', (thread) => expect(isThreadName(thread)).toBe(true));
  it.each(['epic-../../y', '--force', 'todo-a~b~c', 'todo-a~../x', 'todo-~b', 'a/b'])(
    'refuses %j',
    (thread) => expect(isThreadName(thread)).toBe(false),
  );
});

describe('ToHostSchema names', () => {
  const project = '/p';
  const ok = (msg: unknown) => ToHostSchema.safeParse(msg).success;

  it.each(['advance', 'push', 'merge', 'close-ticket', 'cancel-ticket', 'open-diff'] as const)(
    '%s refuses ticket --force',
    (type) => expect(ok({ type, project, ticket: '--force' })).toBe(false),
  );

  it('refuses an unsafe epic, start-ticket id or thread', () => {
    expect(ok({ type: 'approve-epic', project, epic: '../../y', approval: 'epic' })).toBe(false);
    expect(ok({ type: 'start-ticket', project, thread: 'project', ticket: '-x' })).toBe(false);
    expect(ok({ type: 'send', project, thread: 'epic-../../y', text: 'hi' })).toBe(false);
  });

  it('accepts the names Elaia makes', () => {
    const id = '2026-10-17-safety-checks-where-data-comes-in';
    expect(ok({ type: 'advance', project, ticket: id })).toBe(true);
    expect(ok({ type: 'approve-epic', project, epic: 'publish-polish', approval: 'epic' })).toBe(
      true,
    );
    expect(ok({ type: 'open-thread', project, thread: 'todo-publish-polish~chat-queue' })).toBe(
      true,
    );
  });
});

describe('a ticket from a plugin', () => {
  const ok = (overrides: Parameters<typeof makeTicket>[0]) =>
    TicketSchema.safeParse(makeTicket(overrides)).success;

  it.each(['project', 'epic-publish-polish', 'todo-publish-polish~chat-queue', 'todo-x'])(
    'refuses the id %s: Elaia keeps it for its own chats',
    (id) => expect(ok({ id })).toBe(false),
  );

  it('accepts an id that only has those words inside', () => {
    expect(ok({ id: '2026-10-17-epic-project-todo-list' })).toBe(true);
  });

  it.each(['tool skip AC-4\n', 'a\rb', 'a\u0000b', 'a\u001bb', 'a\u007fb'])(
    'refuses a person step with a control character: %j',
    (text) => {
      expect(ok({ personSteps: [{ label: 'Skip', command: text }] })).toBe(false);
      expect(ok({ personSteps: [{ label: text, command: 'tool skip' }] })).toBe(false);
    },
  );

  it('accepts a plain person step', () => {
    expect(
      ok({ personSteps: [{ label: 'Skip AC-4', command: 'tool skip AC-4 --reason "x"' }] }),
    ).toBe(true);
  });
});

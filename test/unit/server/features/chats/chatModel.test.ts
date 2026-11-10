import { describe, expect, it } from 'vitest';
import { modelFor } from '@/server/features/chats/start/chatModel';

const CLAUDE = [{ id: 'default' }, { id: 'opus' }, { id: 'sonnet' }, { id: 'haiku' }];
const COPILOT = [{ id: 'default' }, { id: 'claude-sonnet-5.5' }, { id: 'claude-opus-5.5' }];

describe('the model a chat runs on', () => {
  it('is the one you picked, whatever the tool wishes', () => {
    expect(modelFor('sonnet', 'opus', CLAUDE)).toBe('sonnet');
    expect(modelFor('default', 'opus', CLAUDE)).toBe('default');
  });

  it("is the tool's wish when you picked none", () => {
    expect(modelFor(null, 'opus', CLAUDE)).toBe('opus');
  });

  it("turns a family name into the agent's newest model of that family", () => {
    expect(modelFor(null, 'opus', COPILOT)).toBe('claude-opus-5.5');
  });

  it('is none when the wish fits no model of this agent', () => {
    expect(modelFor(null, 'gpt-6.1-sol', CLAUDE)).toBeNull();
    expect(modelFor(null, 'haiku', COPILOT)).toBeNull();
  });

  it('is none when the tool has no wish', () => {
    expect(modelFor(null, '', CLAUDE)).toBeNull();
  });

  it('skips a pick from the other agent, then follows the wish', () => {
    expect(modelFor('opus', 'sonnet', COPILOT)).toBe('claude-sonnet-5.5');
  });
});

import { createReplies } from '@/server/services/agents/run';
import type { AppDeps, AppState } from './types';

// Everything Elaia keeps in memory while it runs.
export function newState(deps: AppDeps): AppState {
  return {
    deps,
    projects: new Map(),
    turns: createReplies(),
    refreshing: new Map(),
    again: new Set(),
    setupAnswered: new Set(),
    setupGo: new Set(),
    setupAnswers: new Map(),
    setupAgent: new Map(),
    starting: new Set(),
    building: new Set(),
    pressing: new Set(),
    ending: new Map(),
    autoStarted: new Set(),
    keeping: new Map(),
    attention: new Map(),
    live: new Map(),
    coderLines: new Map(),
    lookingAtCoders: false,
    slashCommands: new Map(),
    learningCommands: new Set(),
    modelNames: new Map(),
    liveTokens: new Map(),
    queued: new Map(),
    startingTurns: new Set(),
    stopPressed: new Set(),
    pendingHandOffs: new Map(),
    disposed: false,
    heard: new WeakSet(),
    typedLines: new Map(),
    liveTimer: null,
    viewing: null,
    known: new Map(),
    opened: new Set(),
    limitsAsk: { running: false, failed: false, lastAt: null },
  };
}

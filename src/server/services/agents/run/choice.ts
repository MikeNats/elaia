// Which agent runs a chat turn, and with what limits.
export type AgentChoice =
  | {
      kind: 'claude';
      bin: string;
      permissionMode: string;
      allowedTools: string[];
      readOnly: boolean;
      // Only a Build turn: Inspect's Pause holds its tool calls while this file exists.
      pauseFile?: string;
      denyRules?: string[];
      extraSystemPrompt?: string;
      // Changes from turn to turn (stage, card on screen): sent with each message.
      liveText?: string;
      addDirs?: string[];
      tools?: string[];
      model?: string;
      effort?: string;
    }
  | { kind: 'command'; command: string };

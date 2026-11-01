// How Claude runs a chat turn, and with what limits.
export interface AgentChoice {
  bin: string;
  permissionMode: string;
  allowedTools: string[];
  readOnly: boolean;
  denyRules?: string[];
  extraSystemPrompt?: string;
  // Changes from turn to turn (stage, buttons on screen): sent with each message.
  liveText?: string;
  addDirs?: string[];
  tools?: string[];
  model?: string;
  effort?: string;
}

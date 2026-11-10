import * as vscode from 'vscode';
import type { ElaiaApi } from '@/server/main';
import { settingsFrom } from '@/server/store/settings';
import type { Settings } from '@/server/store/inMemory';

// Agents and workflow tools need POSIX processes and paths (process groups, sh, no .cmd launchers).
export const WINDOWS = 'Elaia runs on macOS and Linux for now.';

// One message, and Open Panel shows it again. Nothing else starts: no app, no agent, no workflow tool.
function stopWith(context: vscode.ExtensionContext, text: string): ElaiaApi {
  void vscode.window.showErrorMessage(text);
  context.subscriptions.push(
    vscode.commands.registerCommand('elaia.open', () => vscode.window.showErrorMessage(text)),
  );
  return { app: null, isPanelOpen: () => false, isTreeVisible: () => false };
}

// What stops Elaia before it starts: Windows, or bad settings (with the name of what to fix).
export function startProblem(context: vscode.ExtensionContext): ElaiaApi | null {
  if (process.platform === 'win32') return stopWith(context, WINDOWS);
  try {
    readSettings();
    return null;
  } catch (err) {
    return stopWith(context, err instanceof Error ? err.message : String(err));
  }
}

// Reads Elaia's settings. A repo's own .vscode/settings.json cannot pick a program, a command or
// a permission: settingsFrom reads only your User values.
export function readSettings(): Settings {
  return settingsFrom(vscode.workspace.getConfiguration('elaia'));
}

// Debug mode, saved in your User settings: your click on the Settings page.
export async function saveDebugMode(on: boolean): Promise<void> {
  const config = vscode.workspace.getConfiguration('elaia');
  await config.update('debugMode', on, vscode.ConfigurationTarget.Global);
}

// Who answers the chats, saved in your User settings: a repo's settings never pick an agent.
export async function saveChatAgent(agent: 'claude' | 'copilot'): Promise<void> {
  const config = vscode.workspace.getConfiguration('elaia');
  await config.update('chatAgent', agent, vscode.ConfigurationTarget.Global);
}

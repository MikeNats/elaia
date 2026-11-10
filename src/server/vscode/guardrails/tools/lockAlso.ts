import path from 'node:path';
import * as vscode from 'vscode';

// Elaia's own code, and VS Code's settings: what an agent edits there runs with no lock.
export function lockAlso(context: vscode.ExtensionContext): string[] {
  const user = path.dirname(path.dirname(context.globalStorageUri.fsPath));
  const extensions = path.dirname(context.extensionPath);
  const vsCode = ['settings.json', 'mcp.json', 'tasks.json', 'keybindings.json'];
  // Run from its own repo (F5): that repo is a project to work on.
  const dev = context.extensionMode === vscode.ExtensionMode.Development;
  return [
    ...(dev ? [] : [context.extensionPath]),
    path.join(extensions, 'extensions.json'),
    ...vsCode.map((file) => path.join(user, file)),
  ];
}

import path from 'node:path';
import * as vscode from 'vscode';
import type { App } from '@/server/app';
import type { ChatRef } from '@/shared';
import { changesSince } from './git';
import { baseUri } from './oldFiles';

// The review: VS Code's own side-by-side diff of every changed file, old left, new right. Only
// the diff opens: no layout change, no chat. The new side is the real file, so edits show at once.
export async function openReview(app: App, ref: ChatRef): Promise<void> {
  const ticket = app.ticket(ref);
  if (!ticket?.worktree)
    throw new Error('This ticket has no worktree yet, so there is nothing to review.');
  const worktree = ticket.worktree;
  const base = await app.workflowFor(ref.project).baseRef(ref.project);
  const { from, changes } = await changesSince(worktree, base);
  if (changes.length === 0) {
    void vscode.window.showInformationMessage(`Elaia: no changes in ${ticket.id} yet.`);
    return;
  }
  const resources = changes.map((c) => {
    const file = c.after ?? c.before ?? '';
    const before = baseUri(ref, c.before ? from : '', c.before ?? file);
    const after = c.after ? vscode.Uri.file(path.join(worktree, c.after)) : baseUri(ref, '', file);
    return [vscode.Uri.file(path.join(worktree, file)), before, after];
  });
  await vscode.commands.executeCommand(
    'vscode.changes',
    `Review: ${ticket.title ?? ticket.id}`,
    resources,
  );
}

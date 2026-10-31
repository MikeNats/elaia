import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { askPlugin, asCode, commandLine, usePlugin } from './addTool';
import { closeCards } from '../cards/line';
import { alreadyPicked, offerPickIfMissing } from './pickTool';
import { chatLineNow, note, addLines } from '../chats/addLines';
import { oneAtATime } from '../../utils/oneAtATime';
import { projectRef } from './buttons';
import type { AppState } from '../../store/types';

const INSTALL_MAX_MS = 15 * 60_000;
const NO_DEFAULT =
  'No default workflow is set. Add one in your User settings (elaia.defaultWorkflow).';

// Runs the install command in Elaia's own tools folder. Null when it worked, else why not.
function runInstall(command: string, cwd: string): Promise<string | null> {
  mkdirSync(cwd, { recursive: true });
  return new Promise((resolve) => {
    const child = spawn(command, { cwd, shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let tail = '';
    const keep = (chunk: Buffer) => (tail = (tail + chunk.toString()).slice(-1500));
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const timer = setTimeout(() => child.kill(), INSTALL_MAX_MS);
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve(err.message);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve(
        code === 0 ? null : `The install stopped (exit ${code}).\n\n\`\`\`text\n${tail}\n\`\`\``,
      );
    });
  });
}

// Use the default workflow: its plugin from your settings, installed first when this machine
// does not have it. Then as for a plugin you typed, and Set up runs on its own.
export function useDefault(app: AppState, project: string): Promise<void> {
  return oneAtATime(app, `default:${project}`, async () => {
    const ref = projectRef(project);
    if (alreadyPicked(app, project)) return;
    closeCards(app, ref, ['use-default']);
    addLines(app, ref, [chatLineNow(app, 'you', 'Use the default workflow')]);
    const wanted = app.deps.settings().defaultWorkflow;
    const [command, ...args] = commandLine(wanted?.plugin ?? '');
    if (!wanted || !command) return note(app, ref, 'error', NO_DEFAULT);
    let answer = await askPlugin(command, args);
    if ('why' in answer && wanted.install) {
      const said = `Installing the default workflow: ${asCode(wanted.install)}. This can take a few minutes.`;
      note(app, ref, 'progress', said);
      const failed = await runInstall(wanted.install, path.join(app.deps.store.root, 'tools'));
      answer = failed ? { why: failed } : await askPlugin(command, args);
    }
    if ('why' in answer) {
      note(app, ref, 'error', `The default workflow did not start. ${answer.why}`);
      return offerPickIfMissing(app, project);
    }
    app.setupGo.add(project);
    await usePlugin(app, project, { id: answer.id, command, args, env: {} });
  });
}

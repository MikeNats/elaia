import path from 'node:path';
import { existsSync, readdirSync, rmSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import {
  ChatLineSchema,
  type ChatLine,
  type ChatRef,
  chatKey,
  COMMIT_CHOICES,
  type CommitChoice,
  type Photo,
} from '@/shared';
import type { Image } from '@/shared/guardrails/input/photoLimits';
import {
  appendLines,
  readLines,
  projectKey,
  safeName,
  dropKey,
  readJson,
  writeJson,
} from './files';
import type { Store } from './index';

export function chatsStore(root: string) {
  const file = (ref: ChatRef) =>
    path.join(root, 'threads', projectKey(ref.project), `${safeName(ref.thread)}.jsonl`);
  const read = (ref: ChatRef): ChatLine[] => readLines(file(ref), ChatLineSchema);
  return {
    file,
    read,
    // Every thread kept for a project, open tickets and closed ones.
    list(project: string): string[] {
      const dir = path.join(root, 'threads', projectKey(project));
      if (!existsSync(dir)) return [];
      return readdirSync(dir)
        .filter((name) => name.endsWith('.jsonl'))
        .map((name) => name.slice(0, -'.jsonl'.length));
    },
    append(ref: ChatRef, entries: ChatLine[]): void {
      appendLines(
        file(ref),
        entries.map((e) => JSON.stringify(e)),
      );
    },
    // A closed ticket's chat, once its copy is in the repo.
    remove(ref: ChatRef): void {
      rmSync(file(ref), { force: true });
    },
  };
}

// Per thread: one agent session per folder. Old files also list allowed tools: those are dropped.
const ThreadSessionsSchema = z.object({ byFolder: z.record(z.string(), z.string()) });
const FileSchema = z.record(z.string(), ThreadSessionsSchema);
type ThreadSessions = z.infer<typeof ThreadSessionsSchema>;

export function sessionsStore(root: string) {
  const file = path.join(root, 'sessions.json');
  const all = () => readJson(file, FileSchema, {});
  const one = (ref: ChatRef): ThreadSessions => all()[chatKey(ref)] ?? { byFolder: {} };
  const save = (ref: ChatRef, value: ThreadSessions) =>
    writeJson(file, { ...all(), [chatKey(ref)]: value });

  return {
    get(ref: ChatRef, folder: string): string | null {
      return one(ref).byFolder[folder] ?? null;
    },
    set(ref: ChatRef, folder: string, sessionId: string): void {
      const current = one(ref);
      save(ref, { ...current, byFolder: { ...current.byFolder, [folder]: sessionId } });
    },
    // A session that can no longer be resumed. The next turn starts a fresh one.
    forget(ref: ChatRef, folder: string): void {
      const current = one(ref);
      const byFolder = { ...current.byFolder };
      delete byFolder[folder];
      save(ref, { ...current, byFolder });
    },
    // Every session of one chat.
    remove: (ref: ChatRef) => dropKey(file, FileSchema, chatKey(ref)),
  };
}

// One small mark per run Elaia already told you about: only the file's name counts. Older
// folders hold whole log copies and a chat.log; a copy still counts as a mark.
export function runsStore(root: string) {
  const dir = (ref: ChatRef) =>
    path.join(root, 'raw', projectKey(ref.project), safeName(ref.thread));
  return {
    dir,
    // A closed ticket's marks, all of them.
    remove(ref: ChatRef): void {
      rmSync(dir(ref), { recursive: true, force: true });
    },
    // Marks a run once, by its key. Returns false when it was already marked.
    mark(ref: ChatRef, key: string): boolean {
      const target = path.join(dir(ref), `${safeName(key)}.log`);
      if (existsSync(target)) return false;
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, '');
      return true;
    },
  };
}

const SeenSchema = z.record(z.string(), z.string());

// When you last looked at each thread, so new messages since then can show a dot.
export function seenStore(root: string) {
  const file = path.join(root, 'seen.json');
  const all = () => readJson(file, SeenSchema, {});
  return {
    // False until Elaia has saved once: then nothing counts as new yet.
    exists: () => existsSync(file),
    get: (ref: ChatRef): string | null => all()[chatKey(ref)] ?? null,
    all,
    remove: (ref: ChatRef) => dropKey(file, SeenSchema, chatKey(ref)),
    mark: (refs: ChatRef[], at: string) =>
      writeJson(file, { ...all(), ...Object.fromEntries(refs.map((r) => [chatKey(r), at])) }),
  };
}

// Your picks in a chat's bar: its model, its effort, and Commit or No commit.

const NameSchema = z.record(z.string(), z.string());

// The model you picked for each chat. A chat with none uses the agent's default.
export function modelsStore(root: string) {
  const file = path.join(root, 'models.json');
  const all = () => readJson(file, NameSchema, {});
  return {
    all,
    remove: (ref: ChatRef) => dropKey(file, NameSchema, chatKey(ref)),
    get: (ref: ChatRef): string | null => all()[chatKey(ref)] ?? null,
    set: (ref: ChatRef, model: string) => writeJson(file, { ...all(), [chatKey(ref)]: model }),
  };
}

// The effort you picked for each chat. A chat with none uses the agent's default.
export function effortsStore(root: string) {
  const file = path.join(root, 'efforts.json');
  const all = () => readJson(file, NameSchema, {});
  return {
    all,
    remove: (ref: ChatRef) => dropKey(file, NameSchema, chatKey(ref)),
    get: (ref: ChatRef): string | null => all()[chatKey(ref)] ?? null,
    set: (ref: ChatRef, effort: string) => writeJson(file, { ...all(), [chatKey(ref)]: effort }),
  };
}

const CommitSchema = z.record(z.string(), z.enum(COMMIT_CHOICES));

// Commit or No commit, for each chat. A chat with none may commit.
export function commitsStore(root: string) {
  const file = path.join(root, 'commits.json');
  const all = () => readJson(file, CommitSchema, {});
  return {
    all,
    remove: (ref: ChatRef) => dropKey(file, CommitSchema, chatKey(ref)),
    get: (ref: ChatRef): CommitChoice | null => all()[chatKey(ref)] ?? null,
    set: (ref: ChatRef, choice: CommitChoice) =>
      writeJson(file, { ...all(), [chatKey(ref)]: choice }),
  };
}

const EXT: Record<Image['mediaType'], string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

// Photos you sent, one folder per chat. Names are Elaia's own: never the name a photo came with.
export function uploadsStore(root: string) {
  const top = path.join(root, 'uploads');
  const abs = (file: string): string => {
    const full = path.resolve(root, file);
    if (!full.startsWith(top + path.sep)) throw new Error(`Not an uploaded photo: ${file}`);
    return full;
  };
  return {
    abs,
    base64: (file: string) => readFileSync(abs(file)).toString('base64'),
    // Every photo of one chat: its folder.
    remove(ref: ChatRef): void {
      const dir = path.join(top, projectKey(ref.project), safeName(ref.thread));
      rmSync(dir, { recursive: true, force: true });
    },
    // Paths are inside the store and use "/", so the webview can make a link from them.
    save(ref: ChatRef, images: Image[]): Photo[] {
      const dir = path.posix.join('uploads', projectKey(ref.project), safeName(ref.thread));
      mkdirSync(path.join(root, dir), { recursive: true });
      const names = (time: number) =>
        images.map((image, i) => path.posix.join(dir, `${time}-${i}.${EXT[image.mediaType]}`));
      // Two sends in the same millisecond: the second takes the next free one.
      let time = Date.now();
      while (names(time).some((file) => existsSync(abs(file)))) time += 1;
      return names(time).map((file, i) => {
        const image = images[i] as Image;
        writeFileSync(abs(file), Buffer.from(image.data, 'base64'));
        return { file, mediaType: image.mediaType };
      });
    },
  };
}

// Each chat's live lines for its next message. A hook prints this file when the message goes in.
export function liveStore(root: string) {
  const file = (ref: ChatRef) =>
    path.join(root, 'live', projectKey(ref.project), `${safeName(ref.thread)}.txt`);
  // Empty text removes the file: the hook then prints nothing.
  const put = (at: string, text: string): string => {
    if (!text) {
      rmSync(at, { force: true });
      return at;
    }
    mkdirSync(path.dirname(at), { recursive: true });
    writeFileSync(at, text);
    return at;
  };
  // A hook checks these files next to the live file, so a change needs no new claude.
  const flagFile = (ref: ChatRef, name: string) => file(ref).replace(/\.txt$/, `.${name}`);
  const setFlag = (at: string, on: boolean) => {
    if (!on) return rmSync(at, { force: true });
    mkdirSync(path.dirname(at), { recursive: true });
    writeFileSync(at, '');
  };
  const flags = (ref: ChatRef, on: LiveFlags): void => {
    setFlag(flagFile(ref, 'read-only'), on.readOnly);
    setFlag(flagFile(ref, 'no-commit'), on.noCommit);
  };
  return {
    file,
    write: (ref: ChatRef, text: string) => put(file(ref), text),
    flags,
    remove(ref: ChatRef): void {
      rmSync(file(ref), { force: true });
      flags(ref, { readOnly: false, noCommit: false });
    },
  };
}

// What this chat's next turn may not do: edit files (a coder owns them), or commit.
export interface LiveFlags {
  readOnly: boolean;
  noCommit: boolean;
}

// A closed ticket's chat: what Elaia kept for it on this machine goes. Kept: token counts and
// usage (the cost record), the published mark, and everything in the repo.
export function forgetChat(store: Store, ref: ChatRef): void {
  store.notebooks.remove(ref);
  store.uploads.remove(ref);
  store.runs.remove(ref);
  store.sessions.remove(ref);
  store.models.remove(ref);
  store.efforts.remove(ref);
  store.commits.remove(ref);
  store.seen.remove(ref);
  store.live.remove(ref);
  // Last: the chat itself goes only after everything else did.
  store.threads.remove(ref);
}

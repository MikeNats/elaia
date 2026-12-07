import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type DragEvent,
} from 'react';
import { chatKey, type ChatRef, type ToClient } from '@/shared';
import { type Image, PHOTO_TYPES } from '@/shared/guardrails/input/photoLimits';
import { photoProblem } from '@/client/features/write/guardrails/input/photoChecks';
import { type ChatBarInfo, ChatBar } from '@/client/features/chatBar/ChatBar';
import type { Post } from '@/client/services/toServer';
import { useVoice, VoiceButton, VoiceNote } from './Voice';

const placeholder = (busy: boolean, canClear: boolean) =>
  busy
    ? 'The agent is working. Your message waits and goes next.'
    : canClear
      ? 'Tell me the next feature or epic. Enter sends, Shift+Enter is a new line.'
      : 'Type a message. Enter sends, Shift+Enter is a new line.';

// While the agent works you can still send: the message waits and goes next. Photos come from
// + or a paste; the bar under the words holds the buttons.
export function MessageBox(p: {
  threadRef: ChatRef;
  busy: boolean;
  queued?: number;
  canClear?: boolean;
  bar: ChatBarInfo;
  post: Post;
}) {
  const { threadRef, busy, queued = 0, canClear = false, bar, post } = p;
  const m = useMessage(threadRef, post);
  const voice = useVoice(threadRef, post, m.addWords);
  const waiting = queued === 1 ? '1 message waits' : `${queued} messages wait`;
  // A / at the start, no space yet: you are picking a command.
  const typed = /^\/\S*$/.test(m.text) ? m.text.slice(1) : null;
  return (
    <div className="message-box">
      <div className="composer">
        <textarea
          ref={m.box}
          value={m.text}
          placeholder={placeholder(busy, canClear)}
          onChange={(event) => m.setText(event.target.value)}
          onKeyDown={m.onKeyDown}
          onPaste={m.onPaste}
          rows={2}
        />
        <PhotoChips photos={m.photos.photos} onRemove={m.photos.remove} />
        <ChatBar {...{ threadRef, bar, post, typed }} onFiles={m.photos.add} onCommand={m.command}>
          {canClear && <ClearLink threadRef={threadRef} busy={busy} post={post} />}
          {busy && (
            <button className="secondary" onClick={() => post({ type: 'stop', ...threadRef })}>
              Stop
            </button>
          )}
          <VoiceButton voice={voice} />
          <button onClick={m.send} disabled={m.empty}>
            Send
          </button>
        </ChatBar>
      </div>
      {m.photos.problem && <p className="small photo-problem">{m.photos.problem}</p>}
      <VoiceNote voice={voice} />
      {queued > 0 && <p className="muted small queued">{waiting} for the agent to finish.</p>}
    </div>
  );
}

// Project chat only: forget the agent; the next message starts a fresh one.
// Clear: a fresh agent, a fresh screen. The chat is still saved, and memory still finds it.
const CLEAR_SAYS =
  'Start a fresh agent that forgets this chat. The screen starts empty; old messages stay saved.';

function ClearLink({ threadRef, busy, post }: { threadRef: ChatRef; busy: boolean; post: Post }) {
  return (
    <button
      className="link clear"
      // Not `disabled`: a disabled button shows no hover text, so you would not know why.
      aria-disabled={busy}
      title={busy ? 'Clear waits until the agent stops. Wait, or press Stop.' : CLEAR_SAYS}
      onClick={() => {
        if (!busy) post({ type: 'clear-chat', ...threadRef });
      }}
    >
      Clear
    </button>
  );
}

// The photos waiting to go with your message: a small picture, the name, and ✕ to take it away.
export function PhotoChips({ photos, onRemove }: { photos: Image[]; onRemove(at: number): void }) {
  if (photos.length === 0) return null;
  return (
    <div className="photo-chips">
      {photos.map((photo, i) => (
        <span key={i} className="photo-chip">
          <img src={dataUrl(photo)} alt="" />
          <span>{photo.name}</span>
          <button aria-label={`Remove ${photo.name}`} onClick={() => onRemove(i)}>
            ✕
          </button>
        </span>
      ))}
    </div>
  );
}

// + : pick photos (png, jpeg, gif, webp), several at once.
export function PlusButton({ onFiles }: { onFiles(files: File[]): void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        className="bar-icon"
        aria-label="Add photos"
        title="Add photos"
        onClick={() => input.current?.click()}
      >
        +
      </button>
      <input
        ref={input}
        type="file"
        accept={PHOTO_TYPES.join(',')}
        multiple
        hidden
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])]);
          // The same file picked again must still count as a change.
          e.target.value = '';
        }}
      />
    </>
  );
}

function readPhoto(file: File): Promise<Image> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const mediaType = file.type as Image['mediaType'];
    const data = () => String(reader.result).split(',')[1] ?? '';
    reader.onload = () => resolve({ name: file.name.slice(0, 200), mediaType, data: data() });
    reader.onerror = () => reject(reader.error ?? new Error(`could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

// Adds the files that can be photos; the last one that cannot says why.
async function addPhotos(have: Image[], files: File[]) {
  let photos = have;
  let problem: string | null = null;
  for (const file of files) {
    const why = photoProblem(file, photos.length);
    if (why) problem = why;
    else {
      const photo = await readPhoto(file).catch(() => null);
      if (photo) photos = [...photos, photo];
      else problem = `Could not read ${file.name}.`;
    }
  }
  return { photos, problem };
}

// Each chat's unsent words and photos, kept while you look at another chat.
const drafts = new Map<string, { text: string; photos: Image[] }>();
// 🎤 words for a chat whose box is not on screen (you moved on while it listened) wait in its draft.
const onScreen = new Set<string>();
if (typeof window !== 'undefined')
  window.addEventListener('message', (event: MessageEvent<ToClient>) => {
    const m = event.data;
    if (m?.type !== 'voice' || !m.text || onScreen.has(chatKey(m.ref))) return;
    const old = draftOf(chatKey(m.ref)).text;
    keepDraft(chatKey(m.ref), { text: old.trim() ? `${old.trimEnd()} ${m.text}` : m.text });
  });

// Every chat's draft goes: each test starts with empty boxes.
export const forgetDrafts = () => drafts.clear();
const draftOf = (key: string) => drafts.get(key) ?? { text: '', photos: [] };
const keepDraft = (key: string, part: Partial<{ text: string; photos: Image[] }>) => {
  const next = { ...draftOf(key), ...part };
  if (!next.text && next.photos.length === 0) drafts.delete(key);
  else drafts.set(key, next);
};

// The photos waiting in a message box. Adds run one after another, so the limit always holds.
export function usePhotos(key = '') {
  const list = useRef<Image[]>(draftOf(key).photos);
  const chain = useRef(Promise.resolve());
  const [photos, setPhotos] = useState<Image[]>(list.current);
  const [problem, setProblem] = useState<string | null>(null);
  const put = (next: Image[], why: string | null) => {
    list.current = next;
    keepDraft(key, { photos: next });
    setPhotos(next);
    setProblem(why);
  };
  const add = (files: File[]) => {
    chain.current = chain.current.then(async () => {
      const done = await addPhotos(list.current, files);
      put(done.photos, done.problem);
    });
  };
  const remove = (at: number) =>
    put(
      list.current.filter((_, i) => i !== at),
      null,
    );
  return { photos, problem, add, remove, clear: () => put([], null) };
}

// The image files among what you pasted.
export const pastedPhotos = (data: DataTransfer | null): File[] =>
  [...(data?.files ?? [])].filter((f) => f.type.startsWith('image/'));

// A saved photo's link: the host puts the store's uploads folder on the page's root element.
export function photoUrl(file: string): string {
  const base = document.getElementById('root')?.dataset.uploads ?? '';
  return `${base}/${file.replace(/^uploads\//, '')}`;
}

export const dataUrl = (photo: Image) => `data:${photo.mediaType};base64,${photo.data}`;

// What you are writing in a chat: the words, the photos, and how they are sent.
export function useMessage(threadRef: ChatRef, post: Post) {
  const key = chatKey(threadRef);
  const [text, setWords] = useState(() => draftOf(key).text);
  const setText = useCallback(
    (next: string | ((old: string) => string)) =>
      setWords((old) => {
        const words = typeof next === 'function' ? next(old) : next;
        keepDraft(key, { text: words });
        return words;
      }),
    [key],
  );
  const box = useRef<HTMLTextAreaElement>(null);
  const photos = usePhotos(key);
  useEffect(() => {
    onScreen.add(key);
    return () => void onScreen.delete(key);
  }, [key]);
  const empty = !text.trim() && photos.photos.length === 0;
  const send = () => {
    if (empty) return;
    const images = photos.photos.length > 0 ? { images: photos.photos } : {};
    post({ type: 'send', ...threadRef, text: text.trim(), ...images });
    setText('');
    photos.clear();
  };
  // Enter sends, Shift+Enter is a new line.
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };
  // A pasted image becomes a photo; pasted text stays text.
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = pastedPhotos(event.clipboardData);
    if (files.length === 0) return;
    event.preventDefault();
    photos.add(files);
  };
  // A command from the / menu goes first; a command already there gives way to it.
  const command = (name: string) => {
    setText((old) => `/${name} ${old.replace(/^\/\S*\s*/, '')}`);
    box.current?.focus();
  };
  // Words from 🎤 go after what you typed; you read them, then press Enter.
  const addWords = useCallback(
    (words: string) => {
      setText((old) => (old.trim() ? `${old.trimEnd()} ${words}` : words));
      box.current?.focus();
    },
    [setText],
  );
  return { text, setText, box, photos, empty, send, onKeyDown, onPaste, command, addWords };
}

function readAsBase64(file: File): Promise<{ name: string; data: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve({ name: file.name, data: String(reader.result).split(',')[1] ?? '' });
    reader.onerror = () => reject(reader.error ?? new Error(`could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

// Files dropped on the main chat go to the host, which saves them in the repo's inbox.
export function useFileDrop(threadRef: ChatRef, enabled: boolean, post: Post) {
  const [dropping, setDropping] = useState(false);
  if (!enabled) return { dropping: false, handlers: {} };
  const handlers = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      setDropping(true);
    },
    onDragLeave: () => setDropping(false),
    onDrop: async (e: DragEvent) => {
      e.preventDefault();
      setDropping(false);
      const files = await Promise.all([...e.dataTransfer.files].map(readAsBase64));
      if (files.length > 0) post({ type: 'drop-files', project: threadRef.project, files });
    },
  };
  return { dropping, handlers };
}

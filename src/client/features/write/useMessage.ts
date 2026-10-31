import { useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import type { ChatRef } from '@/shared';
import type { Post } from '../../services/toServer';
import { pastedPhotos, usePhotos } from './photos';

// What you are writing in a chat: the words, the photos, and how they are sent. `words`: a whole
// message that is one of its words (Inspect's pause, next…) acts at once and is not sent.
export function useMessage(threadRef: ChatRef, post: Post, words?: (word: string) => boolean) {
  const [text, setText] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  const photos = usePhotos();
  const empty = !text.trim() && photos.photos.length === 0;
  const send = () => {
    if (empty) return;
    if (photos.photos.length === 0 && words?.(text.trim().toLowerCase())) return setText('');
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
  return { text, setText, box, photos, empty, send, onKeyDown, onPaste, command };
}

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Image, Photo, ChatRef } from '@/shared';
import { projectKey, safeName } from '../folderNames';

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

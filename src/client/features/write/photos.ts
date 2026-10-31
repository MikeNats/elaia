import { useRef, useState } from 'react';
import { MAX_PHOTO_BYTES, MAX_PHOTOS, PHOTO_TYPES, type Image } from '@/shared';

const TYPES: readonly string[] = PHOTO_TYPES;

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
    if (!TYPES.includes(file.type)) problem = `${file.name} is not a png, jpeg, gif or webp image.`;
    else if (file.size > MAX_PHOTO_BYTES) problem = `${file.name} is over 5 MB.`;
    else if (photos.length >= MAX_PHOTOS) problem = `At most ${MAX_PHOTOS} photos in one message.`;
    else {
      const photo = await readPhoto(file).catch(() => null);
      if (photo) photos = [...photos, photo];
      else problem = `Could not read ${file.name}.`;
    }
  }
  return { photos, problem };
}

// The photos waiting in a message box. Adds run one after another, so the limit always holds.
export function usePhotos() {
  const list = useRef<Image[]>([]);
  const chain = useRef(Promise.resolve());
  const [photos, setPhotos] = useState<Image[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const put = (next: Image[], why: string | null) => {
    list.current = next;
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

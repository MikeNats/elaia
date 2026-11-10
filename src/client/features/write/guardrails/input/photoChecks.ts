import { PHOTO_TYPES, MAX_PHOTO_BYTES, MAX_PHOTOS } from '@/shared/guardrails/input/photoLimits';

const TYPES: readonly string[] = PHOTO_TYPES;

// Why this file cannot go with your message, or null: only photos, small ones, a few at a time.
export function photoProblem(file: File, count: number): string | null {
  if (!TYPES.includes(file.type)) return `${file.name} is not a png, jpeg, gif or webp image.`;
  if (file.size > MAX_PHOTO_BYTES) return `${file.name} is over 5 MB.`;
  if (count >= MAX_PHOTOS) return `At most ${MAX_PHOTOS} photos in one message.`;
  return null;
}

import { z } from 'zod';

// Photos in a message: at most 5, each at most 5 MB, of these types only.
export const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;
export const MAX_PHOTOS = 5;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

// A photo as the webview sends it: base64 data (a 5 MB file is under 7 million characters).
export const ImageSchema = z.strictObject({
  name: z.string().max(200),
  mediaType: z.enum(PHOTO_TYPES),
  data: z.string().max(7_000_000),
});
export type Image = z.infer<typeof ImageSchema>;

// A photo Elaia saved: its path inside the store ("uploads/…"), and its type.
export interface Photo {
  file: string;
  mediaType: string;
}

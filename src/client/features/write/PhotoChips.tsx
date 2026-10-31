import type { Image } from '@/shared';
import { dataUrl } from './photos';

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

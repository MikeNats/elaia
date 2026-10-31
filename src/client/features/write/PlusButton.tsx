import { useRef } from 'react';
import { PHOTO_TYPES } from '@/shared';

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

import { useEffect, type RefObject } from 'react';

// Closer to the bottom than this counts as at the bottom: the last line's padding, and a bit.
const NEAR = 40;

// While you are at the bottom, the chat stays there as anything grows: a message, a card, the
// working line, a photo. Scrolled up to read, you stay put. Another chat opens at its bottom.
export function useStickToBottom(box: RefObject<HTMLDivElement | null>, chat: string) {
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let stuck = true;
    const follow = () => {
      if (stuck) el.scrollTop = el.scrollHeight;
    };
    const onScroll = () => {
      stuck = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR;
    };
    follow();
    el.addEventListener('scroll', onScroll);
    // A photo's load does not bubble: caught on the way down instead.
    el.addEventListener('load', follow, true);
    const changes = typeof MutationObserver === 'undefined' ? null : new MutationObserver(follow);
    changes?.observe(el, { childList: true, subtree: true, characterData: true });
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(follow);
    sizes?.observe(el);
    return () => {
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('load', follow, true);
      changes?.disconnect();
      sizes?.disconnect();
    };
  }, [box, chat]);
}

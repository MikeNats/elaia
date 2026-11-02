import { useEffect, type RefObject } from 'react';
import type { ChatRef } from '@/shared';
import type { Post } from '@/client/services/toServer';

// Tells the host when the thread's last message is on screen: then you have seen it all,
// and its blue dot goes. Leaving the bottom, or hiding the page, says so too.
export function useAtBottom(end: RefObject<HTMLDivElement | null>, ref: ChatRef, post: Post) {
  const { project, thread } = ref;
  useEffect(() => {
    const target = end.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;
    const say = (atBottom: boolean) => post({ type: 'viewing', project, thread, atBottom });
    const watch = new IntersectionObserver(([seen]) => say(Boolean(seen?.isIntersecting)));
    watch.observe(target);
    const onHide = () => say(document.visibilityState === 'visible' && isOnScreen(target));
    document.addEventListener('visibilitychange', onHide);
    return () => {
      watch.disconnect();
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [end, project, thread, post]);
}

function isOnScreen(el: HTMLElement): boolean {
  const box = el.getBoundingClientRect();
  return box.top < window.innerHeight && box.bottom >= 0;
}

// Closer to the bottom than this counts as at the bottom: the last line's padding, and a bit.
const NEAR = 40;

// While you are at the bottom, the chat stays there as anything grows: a message, the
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

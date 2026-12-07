// VS Code's panels show no browser hover text, so Elaia draws its own. Every `title` in the panel
// becomes this box: shown after a short wait, above the thing (below when there is no room).
const WAIT_MS = 350;
const GAP = 6;

function place(tip: HTMLElement, over: HTMLElement): void {
  const box = over.getBoundingClientRect();
  const width = tip.offsetWidth;
  const left = Math.max(GAP, Math.min(box.left, window.innerWidth - width - GAP));
  const above = box.top - tip.offsetHeight - GAP;
  tip.style.left = `${left}px`;
  tip.style.top = `${above >= GAP ? above : box.bottom + GAP}px`;
}

// The title moves to data-tip, so the browser never shows a second box. A thing named only by
// its title keeps that name for screen readers.
function takeTitle(el: HTMLElement): string {
  const title = el.getAttribute('title');
  if (title) {
    el.dataset.tip = title;
    el.removeAttribute('title');
    if (!el.getAttribute('aria-label') && !el.textContent?.trim())
      el.setAttribute('aria-label', title);
  }
  return el.dataset.tip ?? '';
}

export function startHoverTips(doc: Document = document): () => void {
  const tip = doc.createElement('div');
  tip.className = 'hover-tip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  doc.body.appendChild(tip);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let over: HTMLElement | null = null;
  const hide = () => {
    clearTimeout(timer);
    over = null;
    tip.hidden = true;
  };
  const onOver = (event: Event) => {
    const el = (event.target as HTMLElement | null)?.closest?.<HTMLElement>('[title], [data-tip]');
    if (!el || el === over) return;
    hide();
    const text = takeTitle(el);
    if (!text) return;
    over = el;
    timer = setTimeout(() => {
      tip.textContent = text;
      tip.hidden = false;
      place(tip, el);
    }, WAIT_MS);
  };
  const onOut = (event: Event) => {
    const to = (event as MouseEvent).relatedTarget as Node | null;
    if (over && to && over.contains(to)) return;
    hide();
  };
  doc.addEventListener('mouseover', onOver);
  doc.addEventListener('mouseout', onOut);
  doc.addEventListener('mousedown', hide);
  doc.addEventListener('scroll', hide, true);
  return () => {
    hide();
    tip.remove();
    doc.removeEventListener('mouseover', onOver);
    doc.removeEventListener('mouseout', onOut);
    doc.removeEventListener('mousedown', hide);
    doc.removeEventListener('scroll', hide, true);
  };
}

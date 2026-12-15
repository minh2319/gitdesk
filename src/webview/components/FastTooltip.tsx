import { useEffect } from 'react';

const SHOW_DELAY_MS = 300;

/**
 * Shows an element's `title` soon after the pointer rests on it. The webview's own tooltip waits
 * about a second, so icons looked as if they had none. While shown, the title is kept in
 * `data-dl-tip` so the native tooltip does not appear as well; it is put back when the pointer leaves.
 */
export function FastTooltip() {
  useEffect(() => {
    const tip = document.createElement('div');
    tip.className = 'dl-fast-tooltip';
    tip.setAttribute('role', 'tooltip');
    document.body.appendChild(tip);

    let target: HTMLElement | null = null;
    let timer: number | undefined;

    const restore = () => {
      window.clearTimeout(timer);
      tip.classList.remove('show');
      if (target) {
        const text = target.dataset.dlTip;
        delete target.dataset.dlTip;
        // React may have set a new title meanwhile; that one wins
        if (text && !target.hasAttribute('title')) {
          target.setAttribute('title', text);
        }
      }
      target = null;
    };

    const place = (el: HTMLElement) => {
      const box = el.getBoundingClientRect();
      const width = tip.offsetWidth;
      const height = tip.offsetHeight;
      const x = Math.max(4, Math.min(window.innerWidth - width - 4, box.left + box.width / 2 - width / 2));
      let y = box.bottom + 6;
      if (y + height > window.innerHeight - 4) {
        y = box.top - height - 6;
      }
      tip.style.left = `${Math.round(x)}px`;
      tip.style.top = `${Math.round(Math.max(4, y))}px`;
    };

    const onOver = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest<HTMLElement>('[title], [data-dl-tip]');
      if (el === target) {
        return;
      }
      restore();
      if (!el) {
        return;
      }
      const text = el.getAttribute('title') || el.dataset.dlTip;
      if (!text) {
        return;
      }
      target = el;
      el.dataset.dlTip = text;
      el.removeAttribute('title');
      timer = window.setTimeout(() => {
        if (target !== el || !el.isConnected) {
          return;
        }
        tip.textContent = text;
        tip.classList.add('show');
        place(el);
      }, SHOW_DELAY_MS);
    };

    const onOut = (e: PointerEvent) => {
      if (target && !target.contains(e.relatedTarget as Node | null)) {
        restore();
      }
    };

    document.addEventListener('pointerover', onOver);
    document.addEventListener('pointerout', onOut);
    document.addEventListener('pointerdown', restore, true);
    window.addEventListener('scroll', restore, true);
    window.addEventListener('blur', restore);
    return () => {
      restore();
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerout', onOut);
      document.removeEventListener('pointerdown', restore, true);
      window.removeEventListener('scroll', restore, true);
      window.removeEventListener('blur', restore);
      tip.remove();
    };
  }, []);

  return null;
}

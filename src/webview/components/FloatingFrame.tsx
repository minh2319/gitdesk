import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { fitBox, MIN_HEIGHT, MIN_WIDTH, type Box } from '../lib/floatingBox';
import { useRepoStore } from '../store/repoStore';

function defaultBox(): Box {
  const width = Math.round(window.innerWidth * 0.86);
  const height = Math.round(window.innerHeight * 0.8);
  return {
    width,
    height,
    left: Math.round((window.innerWidth - width) / 2),
    top: Math.round((window.innerHeight - height) / 2),
  };
}

type DragKind = 'move' | 'right' | 'bottom' | 'corner';

/**
 * Shows its content in a window floating over the page, which the user moves by its title bar
 * (`handleSelector`) and resizes by its edges. The page stays usable behind it. Without `open`
 * the content is shown where it is. Place and size are kept in the pane sizes.
 */
export function FloatingFrame({
  open,
  handleSelector,
  label,
  onDock,
  children,
}: {
  open: boolean;
  handleSelector: string;
  label: string;
  onDock: () => void;
  children: ReactNode;
}) {
  const paneSizes = useRepoStore((s) => s.paneSizes);
  const setPaneSize = useRepoStore((s) => s.setPaneSize);
  const [dragging, setDragging] = useState<Box | null>(null);
  const [, setViewport] = useState(0);
  const drag = useRef<{ kind: DragKind; x: number; y: number; start: Box } | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onResize = () => setViewport((n) => n + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [open]);

  if (!open) {
    return <>{children}</>;
  }

  const stored =
    paneSizes['float.width'] !== undefined
      ? {
          left: paneSizes['float.left'] ?? 0,
          top: paneSizes['float.top'] ?? 0,
          width: paneSizes['float.width'],
          height: paneSizes['float.height'] ?? 400,
        }
      : defaultBox();
  const box = fitBox(dragging ?? stored, window.innerWidth, window.innerHeight);

  const start = (kind: DragKind, e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { kind, x: e.clientX, y: e.clientY, start: box };
    document.body.classList.add(
      { move: 'dl-moving', right: 'dl-resizing-x', bottom: 'dl-resizing-y', corner: 'dl-resizing-xy' }[kind],
    );
  };

  const move = (e: PointerEvent<HTMLElement>) => {
    const current = drag.current;
    if (!current) {
      return;
    }
    const dx = e.clientX - current.x;
    const dy = e.clientY - current.y;
    const { start: s } = current;
    setDragging(
      current.kind === 'move'
        ? { ...s, left: s.left + dx, top: s.top + dy }
        : {
            ...s,
            width: current.kind === 'bottom' ? s.width : Math.max(MIN_WIDTH, s.width + dx),
            height: current.kind === 'right' ? s.height : Math.max(MIN_HEIGHT, s.height + dy),
          },
    );
  };

  const end = (e: PointerEvent<HTMLElement>) => {
    if (!drag.current) {
      return;
    }
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    document.body.classList.remove('dl-moving', 'dl-resizing-x', 'dl-resizing-y', 'dl-resizing-xy');
    setPaneSize('float.left', box.left);
    setPaneSize('float.top', box.top);
    setPaneSize('float.width', box.width);
    setPaneSize('float.height', box.height);
    setDragging(null);
  };

  const grip = (kind: DragKind) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => start(kind, e),
    onPointerMove: move,
    onPointerUp: end,
    onPointerCancel: end,
  });

  return (
    <div
      className="dl-floating-frame"
      role="dialog"
      aria-label={label}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.preventDefault();
          onDock();
        }
      }}
      onPointerDown={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest(handleSelector) && !target.closest('button, input, select, textarea, a')) {
          start('move', e);
        }
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      {children}
      <span className="dl-floating-grip right" {...grip('right')} />
      <span className="dl-floating-grip bottom" {...grip('bottom')} />
      <span className="dl-floating-grip corner" title="Drag to resize" {...grip('corner')} />
    </div>
  );
}

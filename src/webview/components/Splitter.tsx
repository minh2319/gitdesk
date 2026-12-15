import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { useRepoStore } from '../store/repoStore';

/**
 * The size of a pane the user can drag. Undefined until they drag it, so the pane keeps the size
 * its stylesheet gives it; while dragging, the size is only kept here and is saved on release.
 */
export function usePaneSize(pane: string) {
  const stored = useRepoStore((s) => s.paneSizes[pane]);
  const setPaneSize = useRepoStore((s) => s.setPaneSize);
  const [dragging, setDragging] = useState<number | null>(null);
  return {
    size: dragging ?? stored,
    setDragging,
    save: (size: number | undefined) => {
      setDragging(null);
      setPaneSize(pane, size);
    },
  };
}

/** The style that gives a pane its dragged size, along the axis the splitter moves */
export function paneStyle(
  size: number | undefined,
  axis: 'width' | 'height',
  reserve: number,
): CSSProperties | undefined {
  if (size === undefined) {
    return undefined;
  }
  // The other pane keeps `reserve` pixels even when the window gets smaller than when dragged
  return axis === 'width'
    ? { flex: '0 0 auto', width: size, maxWidth: `calc(100% - ${reserve}px)` }
    : { flex: '0 0 auto', height: size, maxHeight: `calc(100% - ${reserve}px)` };
}

const KEY_STEP = 24;

/**
 * A bar between two panes that resizes one of them: the one before it, or with `sizedAfter` the
 * one after it. Double-click or Home puts the pane back to its default size.
 */
export function Splitter({
  pane,
  orientation,
  sizedAfter = false,
  min,
  reserve,
  label,
}: {
  pane: ReturnType<typeof usePaneSize>;
  /** `vertical` is a vertical bar that changes widths */
  orientation: 'vertical' | 'horizontal';
  sizedAfter?: boolean;
  /** Smallest size of the sized pane */
  min: number;
  /** Smallest size left for the other pane */
  reserve: number;
  label: string;
}) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ start: number; startSize: number; available: number; last: number } | null>(null);
  const horizontal = orientation === 'vertical';

  const sizedElement = (): HTMLElement | null => {
    const bar = barRef.current;
    return (sizedAfter ? bar?.nextElementSibling : bar?.previousElementSibling) as HTMLElement | null;
  };

  const measure = () => {
    const sized = sizedElement();
    const parent = barRef.current?.parentElement;
    if (!sized || !parent) {
      return null;
    }
    const sizedBox = sized.getBoundingClientRect();
    const parentBox = parent.getBoundingClientRect();
    const size = horizontal ? sizedBox.width : sizedBox.height;
    const total = horizontal ? parentBox.width : parentBox.height;
    return { size, available: total - reserve };
  };

  const clamp = (size: number, available: number) =>
    Math.round(Math.max(min, Math.min(size, Math.max(min, available))));

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) {
      return;
    }
    const measured = measure();
    if (!measured) {
      return;
    }
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      start: horizontal ? e.clientX : e.clientY,
      startSize: measured.size,
      available: measured.available,
      last: measured.size,
    };
    document.body.classList.add(horizontal ? 'dl-resizing-x' : 'dl-resizing-y');
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current) {
      return;
    }
    const moved = (horizontal ? e.clientX : e.clientY) - current.start;
    current.last = clamp(current.startSize + (sizedAfter ? -moved : moved), current.available);
    pane.setDragging(current.last);
  };

  const endDrag = (e: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current) {
      return;
    }
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    document.body.classList.remove('dl-resizing-x', 'dl-resizing-y');
    if (current.last !== current.startSize || pane.size !== undefined) {
      pane.save(current.last);
    } else {
      pane.setDragging(null);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const grow = horizontal
      ? { ArrowRight: 1, ArrowLeft: -1 }[e.key]
      : { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (e.key === 'Home') {
      e.preventDefault();
      pane.save(undefined);
      return;
    }
    if (grow === undefined) {
      return;
    }
    const measured = measure();
    if (!measured) {
      return;
    }
    e.preventDefault();
    const delta = grow * KEY_STEP * (sizedAfter ? -1 : 1);
    pane.save(clamp(measured.size + delta, measured.available));
  };

  return (
    <div
      ref={barRef}
      className={`dl-splitter ${horizontal ? 'vertical' : 'horizontal'}`}
      role="separator"
      aria-orientation={horizontal ? 'vertical' : 'horizontal'}
      aria-label={label}
      aria-valuenow={pane.size}
      tabIndex={0}
      title={`${label}: drag to resize, double-click to reset`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={() => pane.save(undefined)}
      onKeyDown={onKeyDown}
    />
  );
}

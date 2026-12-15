export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const MARGIN = 8;
export const MIN_WIDTH = 360;
export const MIN_HEIGHT = 220;

/** Keeps the whole frame inside the window, which may have shrunk since the frame was placed */
export function fitBox(box: Box, viewWidth: number, viewHeight: number): Box {
  const width = Math.max(Math.min(MIN_WIDTH, viewWidth - 2 * MARGIN), Math.min(box.width, viewWidth - 2 * MARGIN));
  const height = Math.max(Math.min(MIN_HEIGHT, viewHeight - 2 * MARGIN), Math.min(box.height, viewHeight - 2 * MARGIN));
  return {
    width,
    height,
    left: Math.max(MARGIN, Math.min(box.left, viewWidth - width - MARGIN)),
    top: Math.max(MARGIN, Math.min(box.top, viewHeight - height - MARGIN)),
  };
}

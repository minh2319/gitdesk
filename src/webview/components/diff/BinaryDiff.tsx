import { FileArchive } from 'lucide-react';
import { useState, type CSSProperties } from 'react';
import type { DiffDocument } from '../../../shared/protocol';
import { formatBytes } from '../../lib/formatBytes';

type ImageMode = 'sideBySide' | 'swipe' | 'fade';

const MODES: { id: ImageMode; label: string; title: string }[] = [
  { id: 'sideBySide', label: 'Side by Side', title: 'Both images next to each other' },
  { id: 'swipe', label: 'Swipe', title: 'One image over the other, with a line to drag between them' },
  { id: 'fade', label: 'Fade', title: 'Fade from the old image to the new one' },
];

/** Kept while stepping from image to image, like the view mode of a text diff */
let lastMode: ImageMode = 'sideBySide';

interface Size {
  width: number;
  height: number;
}

function sizeChange(left: number, right: number): string {
  const delta = right - left;
  if (left === 0 || right === 0 || delta === 0) {
    return '';
  }
  const percent = Math.round((delta / left) * 100);
  return ` (${delta > 0 ? '+' : ''}${percent === 0 ? `${delta} B` : `${percent}%`})`;
}

/** Shows a file that is not text: an image as an image, anything else by its size */
export function BinaryDiff({
  diffDoc,
  leftLabel,
  rightLabel,
}: {
  diffDoc: DiffDocument;
  leftLabel: string;
  rightLabel: string;
}) {
  const { leftImage, rightImage, leftSize, rightSize, path } = diffDoc;
  const [mode, setMode] = useState<ImageMode>(lastMode);
  const [position, setPosition] = useState(50);
  const [sizes, setSizes] = useState<Record<string, Size>>({});

  if (!leftImage && !rightImage) {
    return (
      <div className="dl-center-state">
        <FileArchive size={32} style={{ color: 'var(--jb-text-dim)' }} />
        <h3>Binary file</h3>
        <p>
          {leftLabel}: {leftSize === 0 ? 'none' : formatBytes(leftSize)} &nbsp;•&nbsp; {rightLabel}:{' '}
          {rightSize === 0 ? 'none' : formatBytes(rightSize)}
        </p>
      </div>
    );
  }

  const image = (src: string, label: string, style?: CSSProperties) => (
    <img
      src={src}
      alt={`${label}: ${path}`}
      draggable={false}
      style={style}
      onLoad={(e) => {
        const { naturalWidth: width, naturalHeight: height } = e.currentTarget;
        setSizes((s) => (s[src]?.width === width && s[src]?.height === height ? s : { ...s, [src]: { width, height } }));
      }}
    />
  );
  const facts = (src: string, bytes: number) =>
    [sizes[src] && `${sizes[src].width} × ${sizes[src].height}`, formatBytes(bytes)].filter(Boolean).join(' · ');
  const isPair = Boolean(leftImage && rightImage);
  const [left, right] = [sizes[leftImage ?? ''], sizes[rightImage ?? '']];
  const stackSize = left &&
    right && { maxWidth: Math.max(left.width, right.width), maxHeight: Math.max(left.height, right.height) };

  return (
    <div className="dl-image-diff">
      {isPair && (
        <div className="dl-image-bar">
          <div className="dl-tab-switch" role="tablist" aria-label="How to compare the images">
            {MODES.map(({ id, label, title }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={mode === id}
                title={title}
                className={`dl-tab-btn ${mode === id ? 'active' : ''}`}
                onClick={() => {
                  lastMode = id;
                  setMode(id);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {mode !== 'sideBySide' && (
            <input
              type="range"
              className="dl-image-range"
              min={0}
              max={100}
              value={position}
              aria-label={mode === 'swipe' ? 'Position of the line' : 'Share of the new image'}
              onChange={(e) => setPosition(Number(e.target.value))}
            />
          )}
        </div>
      )}
      {!isPair || mode === 'sideBySide' ? (
        <div className="dl-image-pair">
          {leftImage && (
            <figure className="dl-image-side removed">
              <figcaption>
                <strong>{rightImage ? leftLabel : `${leftLabel}, deleted`}</strong>
                <span>{facts(leftImage, leftSize)}</span>
              </figcaption>
              <div className="dl-image-frame">{image(leftImage, leftLabel)}</div>
            </figure>
          )}
          {rightImage && (
            <figure className="dl-image-side added">
              <figcaption>
                <strong>{leftImage ? rightLabel : `${rightLabel}, new`}</strong>
                <span>
                  {facts(rightImage, rightSize)}
                  {sizeChange(leftSize, rightSize)}
                </span>
              </figcaption>
              <div className="dl-image-frame">{image(rightImage, rightLabel)}</div>
            </figure>
          )}
        </div>
      ) : (
        <div className="dl-image-frame">
          <div className="dl-image-stack" style={stackSize}>
            {image(
              leftImage!,
              leftLabel,
              mode === 'fade' ? { opacity: 1 - position / 100 } : { clipPath: `inset(0 ${100 - position}% 0 0)` },
            )}
            {image(
              rightImage!,
              rightLabel,
              mode === 'fade' ? { opacity: position / 100 } : { clipPath: `inset(0 0 0 ${position}%)` },
            )}
            {mode === 'swipe' && <span className="dl-image-line" style={{ left: `${position}%` }} />}
          </div>
        </div>
      )}
    </div>
  );
}

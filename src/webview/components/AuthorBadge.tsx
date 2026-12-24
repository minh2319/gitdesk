import type { CSSProperties } from 'react';
import { authorHue, authorInitials } from '../lib/authorBadge';

/** A coloured circle with initials. Nothing is loaded from the network for it. */
export function AuthorBadge({ name, large = false }: { name: string; large?: boolean }) {
  return (
    <span
      className={`dl-author-badge ${large ? 'large' : ''}`}
      style={{ '--dl-author-hue': authorHue(name) } as CSSProperties}
      aria-hidden="true"
    >
      {authorInitials(name)}
    </span>
  );
}

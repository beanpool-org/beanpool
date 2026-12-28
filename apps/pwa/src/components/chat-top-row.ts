import type { CSSProperties } from 'react';

/** The header of a chat that scrolls as a page (ChatHeader.tsx): it stays in reach (slice CH3), out over the page's own padding. */
export const chatTopRow: CSSProperties = {
    position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg-primary)', margin: '-1rem -1rem 0',
};

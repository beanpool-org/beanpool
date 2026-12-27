import type { CSSProperties } from 'react';

/** The row with Back at the top of a chat that scrolls as a page: it stays in reach (slice CH3). */
export const chatTopRow: CSSProperties = {
    position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg-primary)', margin: '-1rem -1rem 0', padding: '0.25rem 1rem',
};

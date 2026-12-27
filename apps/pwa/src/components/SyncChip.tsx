/**
 * The sync chip as it is drawn: the dot, the word, and how long ago the last sync was. SyncStatus decides what it says;
 * this file has no state and no imports, so e2e/tour-check.mjs measures the mobile header against the real chip.
 * `stacked` (the mobile header) puts how long ago under the word, as the phone's chip does, so the chip is no wider than
 * its word and the tab's title keeps its room at 320 px (side by side, "Offline 59m ago" is 152 px at 130% text); its sides
 * are the phone chip's 8. `dotOnly` (a mobile header too narrow for the tab's title beside the words, HeaderControls'
 * useDotOnlyChip) draws the dot alone: the words stay laid out, hidden, so the header can tell when they fit again, and the
 * chip's name (and its title, on hover) still says which state it is. The dot takes the state's ink: alone it carries the
 * state, so it holds 3:1 against the chip (WCAG 1.4.11), and the library holds those inks to 4.5:1. `note`: the
 * node's sentence about this key's standing (a private preview, a closed account), in the chip's name and its title; SyncStatus
 * also shows it under the chip, since a touch screen has no hover.
 */

import { t } from '@beanpool/core';

export type SyncMode = 'online' | 'guest' | 'offline';

const STATUS_CONFIG = {
    online: {
        borderColor: 'var(--bp-chip-ok-tint)',
        color: 'var(--bp-ink-success)',
        dot: 'var(--bp-ink-success)',
        bg: 'var(--bg-card)',
    },
    guest: {
        borderColor: 'var(--bp-chip-warn-ink)',
        color: 'var(--bp-chip-warn-ink)',
        dot: 'var(--bp-chip-warn-ink)',
        bg: 'var(--bp-chip-warn-tint)',
    },
    offline: {
        borderColor: 'var(--bp-chip-danger-tint)',
        color: 'var(--bp-ink-danger)',
        dot: 'var(--bp-ink-danger)',
        bg: 'var(--bg-card)',
    },
} as const;

export function SyncChip({
    mode,
    ago,
    pulsing,
    stacked = false,
    dotOnly = false,
    note,
}: {
    mode: SyncMode;
    ago: string | null;
    pulsing: boolean;
    stacked?: boolean;
    dotOnly?: boolean;
    note?: string | null;
}) {
    const config = STATUS_CONFIG[mode];
    const twoLines = stacked && !!ago;
    // Asked at each draw, never kept: the word follows the language the app is in.
    const state = mode === 'online' ? t('Online', undefined, 'sync')
        : mode === 'guest' ? t('Guest')
        : t('Offline', undefined, 'sync');
    const name = ago ? t('{state}, last synced {ago}', { state, ago }) : state;
    const word = (
        <span style={{ color: config.color, whiteSpace: 'nowrap' }}>
            {state}
        </span>
    );
    const when = ago && (
        <span style={{ color: 'var(--text-muted)', fontSize: '0.7rem', whiteSpace: 'nowrap' }}>
            {ago}
        </span>
    );
    return (
        <div
            role="status"
            aria-live="polite"
            aria-label={note ? t('Network status: {name}. {note}', { name, note }) : t('Network status: {name}', { name })}
            title={note || (dotOnly ? name : undefined)}
            data-testid="sync-chip"
            data-dot-only={dotOnly}
            style={{
                position: 'relative',
                overflow: 'hidden',
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: `${twoLines && !dotOnly ? '0.15rem' : '0.3rem'} ${stacked ? '0.5rem' : '0.75rem'}`,
                borderRadius: '9999px',
                background: config.bg,
                border: `1px solid ${config.borderColor}`,
                fontSize: '0.75rem',
                fontWeight: 500,
                transition: 'all 0.3s ease',
            }}
        >
            <span
                aria-hidden="true"
                data-chip-dot
                style={{
                    width: '7px',
                    height: '7px',
                    borderRadius: '50%',
                    background: config.dot,
                    animation: pulsing ? 'pulse 2s infinite' : 'none',
                    flexShrink: 0,
                }}
            />
            <span
                data-chip-words
                aria-hidden={dotOnly || undefined}
                style={{
                    display: 'flex',
                    alignItems: twoLines ? undefined : 'center',
                    flexDirection: twoLines ? 'column' : 'row',
                    gap: twoLines ? undefined : '0.4rem',
                    lineHeight: twoLines ? 1.1 : undefined,
                    ...(dotOnly ? { position: 'absolute', visibility: 'hidden', pointerEvents: 'none' } : {}),
                }}
            >
                {word}
                {when}
            </span>
        </div>
    );
}

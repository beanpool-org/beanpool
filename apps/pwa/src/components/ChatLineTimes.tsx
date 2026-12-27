/** The day pill between two days of a chat, and the time under a line in the middle of it (a system line). */
import { formatDate } from '@beanpool/core';

export function ChatDayPill({ label }: { label: string }) {
    return (
        <div data-testid="chat-day" style={{ alignSelf: 'center', display: 'flex', justifyContent: 'center', margin: '0.4rem 0', maxWidth: '100%' }}>
            <span style={{
                background: 'var(--bg-card)', border: '1px solid var(--border-primary)', color: 'var(--text-secondary)',
                borderRadius: '12px', padding: '0.15rem 0.75rem', fontSize: '0.75rem', fontWeight: 700,
            }}>{label}</span>
        </div>
    );
}

/**
 * A middle line's time of day ("9:05", as under a bubble), nothing for an unreadable stamp. Drawn under the line's own box,
 * not inside it: the box's words are the line's. `inside`: it sits in the line's own wrapper, straight under the box, which has
 * no margin below it to pull up into.
 */
export function ChatLineTime({ at, inside }: { at: string; inside?: boolean }) {
    const d = new Date(at);
    if (isNaN(d.getTime())) return null;
    return (
        <div data-testid="chat-system-time" style={{ alignSelf: 'center', fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: inside ? '0.15rem' : '-0.45rem', marginBottom: inside ? 0 : '0.3rem' }}>
            {formatDate(d, 'time')}
        </div>
    );
}

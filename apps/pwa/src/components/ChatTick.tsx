/**
 * A chat line's mark on the web (chat slice CH1, DESIGN-chat-whatsapp §6): a clock while it is going, one tick when it is
 * sent, two blue ticks when it is read. One drawing each, the same marks as the phone's (components/chat/ChatTick.tsx).
 *
 * The colours are the library's `bubble.meta` and `bubble.read`, which are picked for your own bubble's tint. A mark drawn
 * off the bubble (the "Sending…" line under one, on the page) passes `ink="inherit"` and takes its words' colour.
 */
export type ChatTickState = 'sending' | 'sent' | 'read';

const PATHS: Record<ChatTickState, string> = {
    sending: 'M8 1.5a5 5 0 1 0 0 10a5 5 0 1 0 0-10M8 4v2.7l1.8 1.1',
    sent: 'M3.5 7l3 3 6-7',
    read: 'M1 7l3 3 6-7M7.5 9.5l.5.5 6.5-7',
};

export function ChatTick({ state, label, ink }: { state: ChatTickState; label?: string; ink?: 'inherit' }) {
    return (
        <svg
            data-testid="chat-tick"
            data-state={state}
            role={label ? 'img' : undefined}
            aria-label={label}
            aria-hidden={label ? undefined : true}
            viewBox="0 0 16 13"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{
                // In ems, so a mark grows with the words it sits beside: 16 x 13 px beside the 12 px time.
                width: '1.3333em',
                height: '1.0833em',
                color: ink ?? (state === 'read' ? 'var(--bp-bubble-read)' : 'var(--bp-bubble-meta)'),
                display: 'inline-block',
                flexShrink: 0,
                verticalAlign: 'middle',
            }}
        >
            <path d={PATHS[state]} />
        </svg>
    );
}

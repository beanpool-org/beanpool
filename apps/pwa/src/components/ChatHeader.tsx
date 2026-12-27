/**
 * The one row at the top of every chat on the web (slice CH4, DESIGN-chat-whatsapp-2612-fable.md §5.1 rule 2, the phone's
 * header): back, face, the name with one small line under it, and the ⋮ (ChatMenu.tsx), which holds everything else.
 */
import type { CSSProperties, ReactNode } from 'react';
import { t } from '@beanpool/core';

interface Props {
    testId?: string;
    onBack?: () => void;
    face?: ReactNode;
    title: string;
    line?: string | null;
    lineTestId?: string;
    /** The line wraps and is never cut: another community's address, and that the name isn't confirmed here. */
    wholeLine?: boolean;
    /** What a press on the face and name opens; with none they are no button. */
    owner?: { onOpen: () => void; testId: string; label?: string } | null;
    menu?: ReactNode;
    style?: CSSProperties;
}

const cut: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

export function ChatHeader({ testId = 'chat-header', onBack, face, title, line, lineTestId, wholeLine, owner, menu, style }: Props): ReactNode {
    const named = (
        <>
            {face && <span style={{ flexShrink: 0, display: 'inline-flex' }}>{face}</span>}
            <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, textAlign: 'left' }}>
                <span style={{ fontWeight: 600, fontSize: '1rem', ...cut }}>{title}</span>
                {line && (
                    <span data-testid={lineTestId} style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', ...(wholeLine ? { overflowWrap: 'anywhere' } : cut) }}>{line}</span>
                )}
            </span>
        </>
    );
    const block: CSSProperties = { display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0, flex: '1 1 auto', minHeight: '44px' };
    return (
        <div data-testid={testId} className="px-2 py-0.5 md:px-4 md:py-2" style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', flexShrink: 0, borderBottom: '1px solid var(--border-primary)', ...style }}>
            {onBack && (
                // Its own 44 x 44 target: a press anywhere in the square goes back.
                <button
                    type="button"
                    data-testid="chat-back"
                    onClick={onBack}
                    aria-label={t('Back to chats')}
                    style={{
                        background: 'none', border: 'none', color: 'var(--bp-accent-fill)', fontSize: '1rem', cursor: 'pointer', fontFamily: 'inherit',
                        flexShrink: 0, width: '44px', height: '44px', minWidth: '44px', minHeight: '44px', padding: 0,
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: '8px',
                    }}
                >
                    <span aria-hidden="true">←</span>
                </button>
            )}
            {owner ? (
                <button
                    type="button"
                    data-testid={owner.testId}
                    className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 hover:bg-[var(--bg-hover)]"
                    onClick={owner.onOpen}
                    aria-label={owner.label}
                    style={{ ...block, padding: '0 0.25rem', background: 'none', border: 'none', color: 'inherit', font: 'inherit', cursor: 'pointer', borderRadius: '0.5rem' }}
                >
                    {named}
                </button>
            ) : <div style={{ ...block, padding: '0 0.25rem' }}>{named}</div>}
            {menu}
        </div>
    );
}

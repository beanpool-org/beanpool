/**
 * The one row at the top of every chat on the web (slice CH4, DESIGN-chat-whatsapp-2612-fable.md §5.1 rule 2, the phone's
 * header): back, face, the name with one small line under it, and the ⋮ (ChatMenu.tsx), which holds everything else.
 */
import { useId, type CSSProperties, type ReactNode } from 'react';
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

export function ChatHeader({ testId = 'chat-header', onBack, face, title, line, lineTestId, wholeLine, owner, menu, style }: Props): ReactNode {
    const lineId = useId();
    const named = (
        <>
            {face && <span style={{ flexShrink: 0, display: 'inline-flex' }}>{face}</span>}
            {/* Name and line together stay under Back's 48 px at 1.3x text, so they never make the row taller. */}
            <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, textAlign: 'left', lineHeight: 1.3 }}>
                <span className="truncate" style={{ fontWeight: 600, fontSize: '1rem' }}>{title}</span>
                {line && (
                    <span id={lineId} data-testid={lineTestId} className={wholeLine ? undefined : 'truncate'} style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', ...(wholeLine ? { overflowWrap: 'anywhere' } : {}) }}>{line}</span>
                )}
            </span>
        </>
    );
    const block: CSSProperties = { display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0, flex: '1 1 auto', minHeight: '44px' };
    return (
        <div data-testid={testId} className="px-2 py-0.5 md:px-4 md:py-2" style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', flexShrink: 0, borderBottom: '1px solid var(--border-primary)', ...style }}>
            {onBack && (
                // Its own target, 44 px wide and 48 tall: a press anywhere in it goes back.
                <button
                    type="button"
                    data-testid="chat-back"
                    onClick={onBack}
                    aria-label={t('Back to chats')}
                    className="min-w-[44px] min-h-[48px] inline-flex items-center justify-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    style={{ background: 'none', border: 'none', color: 'var(--bp-accent-fill)', fontSize: '1rem', cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0, minWidth: '44px', padding: 0 }}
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
                    // The label stands in for what is inside, so the small line is read after it.
                    aria-describedby={owner.label && line ? lineId : undefined}
                    style={{ ...block, padding: '0 0.25rem', background: 'none', border: 'none', color: 'inherit', font: 'inherit', cursor: 'pointer', borderRadius: '0.5rem' }}
                >
                    {named}
                </button>
            ) : <div style={{ ...block, padding: '0 0.25rem' }}>{named}</div>}
            {menu}
        </div>
    );
}

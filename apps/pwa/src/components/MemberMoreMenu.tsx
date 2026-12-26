/**
 * The ⋯ menu on a member's profile (DESIGN-web-phone-parity-2612-fable.md §2.3, slice R2): Add to my contacts, Report and
 * Block or Unblock, each one row, once on the page. Each row opens its own sheet.
 */
import { useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cleanName, t } from '@beanpool/core';
import { useDialogFocus } from './dialog-focus';
import type { MemberSheetKind } from './MemberSheet';

interface Props {
    name: string | null | undefined;
    blocked: boolean;
    /** Absent where they can't be added (already a contact, blocked, no list open here). */
    onAddToContacts?: () => void;
    onPick: (kind: MemberSheetKind) => void;
    onClose: () => void;
}

const ITEM = 'w-full text-left min-h-[48px] py-2.5 px-3 rounded-xl text-sm font-semibold break-words hover:bg-nature-100 dark:hover:bg-nature-800 border-none bg-transparent cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500';

/** What Block (or Unblock) someone reads on a button: with their name, or a whole phrase without it. */
export function blockLabel(name: string | null | undefined, blocked: boolean): string {
    const who = cleanName(name);
    if (blocked) return who ? t('Unblock {name}', { name: who }) : t('Unblock member');
    return who ? t('Block {name}', { name: who }) : t('Block member');
}

export function MemberMoreMenu({ name, blocked, onAddToContacts, onPick, onClose }: Props): ReactNode {
    const dialogRef = useRef<HTMLDivElement>(null);
    useDialogFocus(dialogRef, onClose);
    const who = cleanName(name);
    const row = (label: string, onClick: () => void, testId: string, ink: string) => (
        <button type="button" data-testid={testId} onClick={() => { onClose(); onClick(); }} className={`${ITEM} ${ink}`}>{label}</button>
    );
    const plain = 'text-nature-900 dark:text-white';
    return createPortal(
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200" onClick={onClose}>
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="member-more-title"
                tabIndex={-1}
                onClick={(e) => e.stopPropagation()}
                className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl w-full max-w-xs max-h-full overflow-y-auto p-4 sm:p-5 shadow-xl flex flex-col gap-2 outline-none"
            >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-nature-100 dark:border-nature-800">
                    <h2 id="member-more-title" tabIndex={-1} className="m-0 min-w-0 text-base font-bold text-nature-950 dark:text-white outline-none break-words">{t('More options')}</h2>
                    <button type="button" onClick={onClose} aria-label={t('Close menu')}
                        className="shrink-0 w-11 h-11 flex items-center justify-center p-1 rounded-xl text-nature-600 dark:text-nature-300 hover:text-nature-900 dark:hover:text-white border-none bg-transparent cursor-pointer text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
                        ✕
                    </button>
                </div>
                {onAddToContacts && row(t('＋ Add to my contacts'), onAddToContacts, 'add-to-contacts', plain)}
                {row(who ? t('Report {name}', { name: who }) : t('Report member'), () => onPick('report'), 'member-more-report', 'text-bp-ink-danger')}
                {row(blockLabel(name, blocked), () => onPick(blocked ? 'unblock' : 'block'), 'member-more-block', blocked ? plain : 'text-bp-ink-danger')}
            </div>
        </div>,
        document.body,
    );
}

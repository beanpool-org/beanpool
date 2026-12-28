/**
 * The one row the rest of a long run folds into on the Pulse (core pulse-fold.ts), the phone's components/PulseFoldRow: the
 * person's small picture, "12 more from Damo" and a chevron. A tap opens the posts under it, a second tap closes them. One
 * line: a long name is cut and the number stays, wherever the language puts it. It takes one place in the list's grid, so a
 * wide screen's rows have no holes in them.
 */
import { pulseFoldWords, t, type PulseFold } from '@beanpool/core';
import { type PulseFeedItem } from '../lib/api';
import { resolveAvatarUrl } from '../lib/avatar';
import { MemberAvatar } from './MemberAvatar';

export function PulseFoldRow({ fold, onToggle }: { fold: PulseFold<PulseFeedItem>; onToggle: (fold: PulseFold<PulseFeedItem>) => void }) {
    const words = pulseFoldWords(fold, fold.first.callsign?.trim() || t('Neighbour'));
    return (
        <button
            type="button"
            data-testid={`pulse-fold-${fold.first.id}`}
            onClick={() => onToggle(fold)}
            aria-expanded={fold.open}
            aria-label={words.line}
            className="self-start w-full min-w-0 min-h-[44px] flex items-center gap-2 px-3 py-2 rounded-2xl border border-border-primary bg-bg-card text-left cursor-pointer shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bp-accent-fill"
        >
            <span aria-hidden="true" className="shrink-0 flex">
                <MemberAvatar avatarUrl={resolveAvatarUrl(fold.first.avatarUrl)} pubkey={fold.ownerPubkey} callsign={words.name} size={28} alt="" />
            </span>
            {/* The sentence in three pieces, so only the name gives way. The edge spaces are kept (whitespace-pre). In Arabic,
                Persian and Urdu the pieces run from the right, and stay by the picture (justify-end). */}
            <span dir={words.rtl ? 'rtl' : 'ltr'} className={`min-w-0 flex-1 flex items-center text-sm font-semibold text-text-primary whitespace-pre ${words.rtl ? 'justify-end' : ''}`}>
                <span className="shrink-0">{words.before}</span>
                <span dir="auto" className="min-w-[2ch] truncate">{words.name}</span>
                <span className="shrink-0">{words.after}</span>
            </span>
            <span aria-hidden="true" className="shrink-0 text-base font-bold text-text-secondary">{fold.open ? '⌃' : '⌄'}</span>
        </button>
    );
}

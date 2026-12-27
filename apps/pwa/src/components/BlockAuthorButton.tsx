/**
 * Block (or Unblock) whoever posted a listing or an event, beside its Report (DESIGN-web-phone-parity-2612-fable.md §2.3,
 * slice R2), as the phone's post page has it. It opens the one Block sheet (MemberSheet.tsx). Once a block is taken and its
 * sheet closed, `onBlocked` leaves the page, whose post the Market no longer lists.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { getBlockedUsers, onBlocklistUpdated } from '../lib/blocklist';
import { blockLabel } from './MemberMoreMenu';
import { MemberSheet } from './MemberSheet';
import { PAGE_INK, PAGE_TYPE } from './market-card-shell';

interface Props {
    me: string;
    authorPubkey: string;
    name: string | null | undefined;
    onBlocked?: () => void;
}

export function BlockAuthorButton({ me, authorPubkey, name, onBlocked }: Props): ReactNode {
    const button = useRef<HTMLButtonElement>(null);
    const [blocked, setBlocked] = useState(() => getBlockedUsers().includes(authorPubkey));
    const [sheet, setSheet] = useState<'block' | 'unblock' | null>(null);
    useEffect(() => {
        const read = () => setBlocked(getBlockedUsers().includes(authorPubkey));
        read();
        return onBlocklistUpdated(read);
    }, [authorPubkey]);
    return (
        <>
            <button
                ref={button}
                type="button"
                data-testid="block-author"
                onClick={() => setSheet(blocked ? 'unblock' : 'block')}
                className={`inline-flex items-center min-h-[48px] min-w-0 px-0 text-left break-words bg-transparent border-0 cursor-pointer hover:underline ${PAGE_TYPE.report} ${PAGE_INK.danger} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 rounded`}
            >
                {blockLabel(name, blocked)}
            </button>
            {sheet && (
                <MemberSheet
                    kind={sheet}
                    me={me}
                    targetPubkey={authorPubkey}
                    name={name}
                    onClose={() => setSheet(null)}
                    onBlockChanged={(now) => { if (now) onBlocked?.(); }}
                    focusBack={() => button.current}
                />
            )}
        </>
    );
}

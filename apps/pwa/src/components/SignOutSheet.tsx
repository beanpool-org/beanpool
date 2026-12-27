/**
 * "Sign out of this browser" in Settings (DESIGN-account-safety-words-2612-fable.md §2.4, slice AS2): the sheet core picks
 * for what is known now (@beanpool/core sign-out-sheet.ts), its words, and its buttons one under another. The phone's twin
 * is apps/native/components/settings/SignOutSheet.tsx. A browser has no lock to ask, so Sign out goes at the tap.
 *
 * The facts are read as the sheet opens, and again when the member comes back to it from the 12 words (Settings draws it
 * afresh). "I still have my 12 words" counts at once here, and is kept on the account.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { signOutQuestion, signOutSheet, t, type SignOutAction, type SignOutButton, type SignOutFacts } from '@beanpool/core';
import type { BeanPoolIdentity } from '../lib/identity';
import { readSignOutFacts } from '../lib/sign-out-facts';
import type { WayBackAnswer } from '../lib/way-back-answer';
import { ContactsSignOutNote } from './ContactsSignOutNote';
import { AddSignIn } from './OneWayBack';

const LOOKS: Record<SignOutButton['look'], string> = {
    main: 'bg-bp-cta-fill hover:bg-bp-cta-hover text-bp-cta-on border-transparent',
    danger: 'bg-bp-danger-fill hover:bg-bp-danger-hover text-bp-danger-on border-transparent',
    plain: 'bg-transparent text-nature-900 dark:text-white border-nature-300 dark:border-nature-700',
    quiet: 'bg-transparent text-nature-700 dark:text-nature-200 border-transparent underline',
};

/** One of the Leaving sheets' buttons (this one's and DeleteAccountPanel's): the full width, one under another. */
export function SheetButton({ look, testid, disabled, onClick, children }: {
    look: SignOutButton['look'];
    testid?: string;
    disabled?: boolean;
    onClick: () => void;
    children: ReactNode;
}) {
    return (
        <button type="button" data-testid={testid} disabled={disabled} onClick={onClick}
            className={`w-full min-h-[48px] px-4 py-3 rounded-xl text-sm font-bold border cursor-pointer break-words disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${LOOKS[look]}`}>
            {children}
        </button>
    );
}

export function SignOutSheet({ identity, busy, keepsNoCopies, ask, onShowWords, onStillHave, onSignOut, onClose }: {
    identity: BeanPoolIdentity;
    busy: boolean;
    /** The community keeps no copies of members' accounts, so a sign-in is not offered as a way back. */
    keepsNoCopies: boolean;
    /** Asks for the one answer now, for Settings' row and card too, so what they say above is what this goes by. */
    ask?: () => Promise<WayBackAnswer>;
    onShowWords: () => void;
    onStillHave: () => void;
    onSignOut: () => void;
    onClose: () => void;
}) {
    const [facts, setFacts] = useState<SignOutFacts | null>(null);
    const [question, setQuestion] = useState(false);
    useEffect(() => {
        let gone = false;
        setFacts(null);
        void readSignOutFacts(identity, keepsNoCopies, ask).then((found) => { if (!gone) setFacts(found); });
        return () => { gone = true; };
    }, [identity, keepsNoCopies]);

    const sheet = facts && (question ? signOutQuestion() : signOutSheet(facts));
    // A new sheet is read from its title: the button that opened it may be gone.
    const title = useRef<HTMLHeadingElement>(null);
    useEffect(() => { title.current?.focus(); }, [sheet?.title]);

    const act: Record<SignOutAction, () => void> = {
        'sign-out': onSignOut,
        'show-words': onShowWords,
        'still-have': () => { setFacts((f) => f && { ...f, saidKept: true }); onStillHave(); },
        'add-sign-in': () => undefined, // AddSignIn below is that button.
        'leave-anyway': () => setQuestion(true),
        'go-back': () => setQuestion(false),
        cancel: onClose,
    };
    const drawn = (b: SignOutButton) => (b.action === 'add-sign-in'
        ? <AddSignIn key={b.action} identity={identity} label={b.label} />
        : (
            <SheetButton key={b.action} testid={`sign-out-${b.action}`} look={b.look} disabled={busy} onClick={act[b.action]}>
                {busy && b.action === 'sign-out' ? t('Signing Out...') : b.label}
            </SheetButton>
        ));

    return (
        <section data-testid="sign-out-sheet" className="bg-white dark:bg-nature-900 rounded-2xl p-5 border border-nature-200 dark:border-nature-700 shadow-sm space-y-3 min-w-0">
            {!sheet ? (
                <>
                    <p role="status" className="text-sm text-nature-700 dark:text-nature-200 m-0">{t('Checking…')}</p>
                    {drawn({ action: 'cancel', label: t('Cancel'), look: 'plain' })}
                </>
            ) : (
                <>
                    <h3 ref={title} tabIndex={-1} className="font-bold text-base text-nature-900 dark:text-white m-0 break-words focus:outline-none">{sheet.title}</h3>
                    {sheet.lines.map((line) => (
                        <p key={line} className="text-sm text-nature-700 dark:text-nature-200 leading-relaxed m-0 break-words">{line}</p>
                    ))}
                    {/* Signing out takes this browser's contacts copy: said first when the community lacks the latest. */}
                    <ContactsSignOutNote identity={identity} />
                    <div className="space-y-2 pt-1">{sheet.buttons.map(drawn)}</div>
                </>
            )}
        </section>
    );
}

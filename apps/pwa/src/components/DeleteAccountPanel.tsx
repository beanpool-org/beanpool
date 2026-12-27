/**
 * "Delete my account" in Settings (DESIGN-account-safety-words-2612-fable.md §2.5, slice AS3): one screen, its words from
 * core (@beanpool/core delete-account.ts), the same as the phone's (apps/native/components/settings/DeleteAccountPage.tsx).
 * A browser has no lock to ask, so the typed name is the last question.
 *
 * The panel asks, and no more: from the tap the delete is held above every page (lib/delete-run.ts) and drawn over the whole
 * app until its answer is put away (DeleteRunDialog.tsx), so leaving this panel loses nothing. What goes from this browser on
 * the community's yes is exactly what the panel said, since the button waits for the plan. Beside core's words is the web's own
 * one: where the phone app's key vault copy is removed.
 */
import { useCallback, useEffect, useState } from 'react';
import { deleteAccountScreen, SIGN_OUT_WORDS, t, typedToDelete } from '@beanpool/core';
import { hostOf, planWebDelete, WEB_VAULT_COPY_LINE, type WebDeletePlan } from '../lib/delete-here';
import { askToDelete, useDeleteRun } from '../lib/delete-run';
import type { BeanPoolIdentity } from '../lib/identity';
import { keyLineWords } from './key-lines';
import { SheetButton } from './SignOutSheet';

export function DeleteAccountPanel({ identity, community, names, beans, wordsHere, onShowWords, onSignOut, onHoliday, onClose }: {
    identity: BeanPoolIdentity;
    /** The community's address, until the plan names it. */
    community: string | null;
    /** The member's names: the one this community shows first, then this browser's own. */
    names: ReadonlyArray<string | null | undefined>;
    beans: boolean;
    wordsHere: boolean;
    onShowWords: () => void;
    onSignOut: () => void;
    onHoliday: () => void;
    onClose: () => void;
}) {
    // What the delete does in this browser, asked as the panel opens. Null while the page's own community is asked.
    const [plan, setPlan] = useState<WebDeletePlan | null>(null);
    const [typed, setTyped] = useState('');
    useEffect(() => {
        let gone = false;
        setPlan(null);
        void planWebDelete(identity.publicKey).then((found) => { if (!gone) setPlan(found); });
        return () => { gone = true; };
    }, [identity.publicKey]);

    const here = plan ? hostOf(plan.here) : community;
    const kept = plan?.kind === 'this-one' ? [{ name: hostOf(plan.keeps.url), reached: plan.keeps.membership === 'member' }] : [];
    const s = deleteAccountScreen({
        on: 'browser', community: here, name: names.find((name) => !!name?.trim()), beans, wordsHere, others: plan ? kept : null,
    });

    // Read from its title: the button that opened it is gone.
    const title = useCallback((el: HTMLHeadingElement | null) => el?.focus(), []);

    // The dialog is over all of this while a delete is up; nothing here can be pressed behind it.
    const run = useDeleteRun();
    const busy = !!run;
    // The account is gone: Settings' rows are what is left, with Sign out to finish where this browser couldn't be cleared.
    const gone = run?.outcome?.kind === 'deleted' || run?.outcome?.kind === 'deleted-but';
    useEffect(() => { if (gone) onClose(); }, [gone]);

    const line = 'text-sm leading-relaxed m-0 break-words';
    return (
        <section data-testid="delete-account" className="bg-white dark:bg-nature-900 text-nature-900 dark:text-white rounded-2xl p-5 border border-nature-200 dark:border-nature-700 shadow-sm space-y-3 min-w-0">
            <h3 ref={title} tabIndex={-1} className="font-bold text-base text-red-900 dark:text-red-300 m-0 break-words focus:outline-none">{s.title}</h3>
            <ul data-testid="delete-points" className="list-disc rounded-xl py-3 pr-3 pl-7 m-0 space-y-2 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-900 dark:text-red-300">
                {s.points.map((point) => <li key={point} className="text-sm leading-relaxed break-words">{point}</li>)}
            </ul>
            <div data-testid="delete-stays" aria-live="polite" className="space-y-2 text-nature-800 dark:text-nature-100">
                {s.checking && <p className={line}>{s.checking}</p>}
                {s.stays.map((l) => <p key={l} className={line}>{l}</p>)}
                {plan?.kind === 'last' && <p data-testid="delete-vault-copy" className={line}>{keyLineWords(WEB_VAULT_COPY_LINE)}</p>}
                {s.keepWords && (
                    <>
                        <p className={`${line} font-bold`}>{s.keepWords}</p>
                        <SheetButton look="plain" disabled={busy} onClick={onShowWords}>{t(SIGN_OUT_WORDS.showWords)}</SheetButton>
                    </>
                )}
            </div>
            <div>
                {[{ ...s.signOut, go: onSignOut }, { ...s.holiday, go: onHoliday }].map(({ line: question, link, go }) => (
                    <button key={link} type="button" disabled={busy} onClick={go}
                        className="block w-full min-h-[48px] py-2 text-left text-sm bg-transparent border-none cursor-pointer break-words text-nature-800 dark:text-nature-100 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-lg">
                        <span>{question}</span>{' '}<span className="font-bold underline">{link}</span>
                    </button>
                ))}
            </div>
            <label htmlFor="delete-type-name" className="block text-sm font-bold break-words">{s.typeLabel}</label>
            <input
                id="delete-type-name"
                type="text"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                aria-describedby={s.orWord ? 'delete-or-word' : undefined}
                disabled={busy}
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                className="w-full min-h-[48px] py-2.5 px-3 rounded-xl border border-red-300 dark:border-red-800 bg-white dark:bg-nature-950 text-nature-900 dark:text-white text-base disabled:opacity-50"
            />
            {s.orWord && <p id="delete-or-word" className={`${line} text-nature-700 dark:text-nature-200`}>{s.orWord}</p>}
            <div className="space-y-2 pt-1">
                <SheetButton look="danger" testid="delete-button" disabled={busy || !plan || !typedToDelete(typed, names)} onClick={() => plan && askToDelete(identity, plan)}>
                    {s.button}
                </SheetButton>
                <SheetButton look="quiet" disabled={busy} onClick={onClose}>{t('Cancel')}</SheetButton>
            </div>
        </section>
    );
}

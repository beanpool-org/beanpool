/**
 * "Your way back in" in Settings (DESIGN-account-safety-words-2612-fable.md §2.2 and §2.3, slice AS5): the member's 12 words,
 * a sign-in, their community's admins, and every place a copy is kept. The phone's twin is
 * apps/native/components/settings/WayBackScreen.tsx; the words are core's (way-back-screen.ts), the same on both.
 *
 * The one place in Settings the 12 words are drawn. They are read from this browser's store at the tap on Show my 12 words
 * (lib/identity.ts getMnemonic) and never before it: here, or in Settings' sheets, which open this with `showNow`. They are
 * held by this component alone, and let go on Hide, when the screen is left, when another page is drawn over it (`covered`),
 * and when the browser puts the page away: another tab, another app, a page kept for Back. Shown again only at a new tap.
 *
 * Whether anything is kept is the one answer (lib/way-back-answer.ts), handed in: this asks nobody.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { SIGN_OUT_WORDS, t, wayBackLine, wayBackSignedIn, WAY_BACK_SCREEN_WORDS as W } from '@beanpool/core';
import { getMnemonic, hasMnemonic, STORE_WOULD_NOT_OPEN_SENTENCE, type BeanPoolIdentity } from '../lib/identity';
import type { WayBackAnswer } from '../lib/way-back-answer';
import { WEB_COPY_CLEARS_LINE, copyWordsForAMinute, leftTheWordsScreen } from '../lib/words-clipboard';
import { keyLineWords } from './key-lines';
import { RecoveryKitButton } from './RecoveryKitButton';
import { waysBackWithoutWords } from './SignInRecoveryLine';
import { SheetButton } from './SignOutSheet';

const LINE = 'm-0 text-sm leading-relaxed text-nature-800 dark:text-nature-100 break-words';
const NOTE = 'm-0 text-xs leading-relaxed text-nature-600 dark:text-nature-300 break-words';

/** A block's heading and what is known of it. `state` null: nothing is said. */
function Heading({ id, title, state, good }: { id: string; title: string; state: string | null; good: boolean }) {
    return (
        // The state drops under the title where both don't fit (320 px at 1.3x text, a longer language).
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <h4 id={id} className="m-0 min-w-0 text-base font-bold text-nature-950 dark:text-white break-words">{title}</h4>
            {state && (
                <span className={`min-w-0 text-[13px] font-bold break-words ${good ? 'text-bp-ink-success' : 'text-nature-600 dark:text-nature-300'}`}>
                    {good && <span aria-hidden="true">✓ </span>}{state}
                </span>
            )}
        </div>
    );
}

export function WayBackScreen({ identity, answer, showNow = 0, covered = false, onKept, alert, signIn, children }: {
    identity: BeanPoolIdentity;
    /** Whether a way back is kept (Settings' one answer); undefined while asking. */
    answer: WayBackAnswer | undefined;
    /** The taps so far on Show my 12 words elsewhere in Settings: each new one is the tap they are read at. 0: none opened this. */
    showNow?: number;
    /** Another page is drawn over this one. */
    covered?: boolean;
    /** The tick, or Yes after the recovery kit: "I still have my 12 words", which can only be told yes. */
    onKept: () => void;
    /** Someone is trying to get into the account: above everything. */
    alert: ReactNode;
    /** The sign-in block. */
    signIn: ReactNode;
    /** The community's admins, and "Where your account can be brought back from". */
    children: ReactNode;
}) {
    const wordsHere = hasMnemonic(identity);
    const [words, setWords] = useState<string[] | null>(null);
    const [problem, setProblem] = useState<'none' | 'store' | null>(null);
    const [reading, setReading] = useState(false);
    const [copied, setCopied] = useState(false);
    // Moved on by everything that puts the words away: a read that comes back after it shows nothing.
    const turn = useRef(0);

    async function show() {
        const mine = ++turn.current;
        setProblem(null);
        setReading(true);
        const found = await getMnemonic(identity).then((w) => w ?? 'none' as const, () => 'store' as const);
        if (mine !== turn.current) return;
        setReading(false);
        if (typeof found === 'string') setProblem(found);
        else setWords(found);
    }
    function putAway() {
        turn.current += 1;
        setWords(null);
        setReading(false);
        setCopied(false);
    }

    useEffect(() => {
        if (showNow > 0 && wordsHere && !covered) void show();
        return () => { turn.current += 1; };
    }, [showNow]);
    useEffect(() => putAway, [identity.publicKey]);
    useEffect(() => {
        // Before the browser keeps a picture of the page, or the page itself: out of it now, not at the next paint.
        const away = () => { if (document.visibilityState === 'hidden') flushSync(putAway); };
        const left = () => flushSync(putAway);
        document.addEventListener('visibilitychange', away);
        window.addEventListener('pagehide', left);
        return () => {
            document.removeEventListener('visibilitychange', away);
            window.removeEventListener('pagehide', left);
        };
    }, []);
    useEffect(() => { if (covered) putAway(); }, [covered]);
    // Off this screen, the page can no longer vouch that nothing else was copied since (lib/words-clipboard.ts).
    useEffect(() => {
        if (!covered) return leftTheWordsScreen;
    }, [covered]);

    // On the clipboard for a minute, then cleared if nothing else can have been copied since.
    async function copy() {
        if (!words || !(await copyWordsForAMinute(words.join(' ')))) return;
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    }

    // The screen is read from its own title.
    const title = useRef<HTMLHeadingElement>(null);
    const opened = useRef(false);
    useEffect(() => {
        title.current?.focus({ preventScroll: true });
        // Asked for from further down this screen: the words are at its top.
        if (opened.current) title.current?.scrollIntoView?.({ block: 'start' });
        opened.current = true;
    }, [showNow]);

    const kept = answer?.saidKept === true;
    const signedIn = answer ? wayBackSignedIn(answer) : null;
    const drawn = covered ? null : words;
    return (
        <div data-testid="way-back-screen" className="space-y-6 min-w-0">
            <div className="space-y-2">
                <h3 ref={title} tabIndex={-1} className="m-0 text-lg font-bold text-nature-950 dark:text-white break-words focus:outline-none">{t(W.title)}</h3>
                <p className={LINE}>{wayBackLine(null, null, 'browser')}</p>
            </div>
            {alert}

            <section data-testid="way-back-words" aria-labelledby="way-back-words-title" className="space-y-3">
                <Heading id="way-back-words-title" title={t(W.wordsTitle)} state={kept ? t(W.wordsKept) : null} good />
                {wordsHere ? (
                    <>
                        <p className={LINE}>{t(W.wordsOpen)}</p>
                        <p className={LINE}>{t(W.wordsPrivate)}</p>
                    </>
                ) : (
                    // Most often brought back from a sign-in's copy that didn't carry them (web-restore.ts): what does then.
                    <div data-testid="seed-not-here" className="space-y-2">
                        <p className={LINE}>{t(W.noCopy.browser)}</p>
                        <p className={LINE}>{waysBackWithoutWords(answer?.listed)}</p>
                    </div>
                )}
                <p className={NOTE}>{t('Browsers can clear saved data without warning: Safari does it after 7 days without a visit.')}</p>
                {wordsHere && !drawn && (
                    <SheetButton look="main" testid="way-back-show" disabled={reading} onClick={() => void show()}>{t(SIGN_OUT_WORDS.showWords)}</SheetButton>
                )}
                {problem && (
                    <p role="alert" className="m-0 text-sm text-red-800 dark:text-red-300 break-words">
                        {problem === 'store' ? keyLineWords(STORE_WOULD_NOT_OPEN_SENTENCE) : t(W.noCopy.browser)}
                    </p>
                )}
                {drawn && (
                    <>
                        {/* Two to a row on a phone, each under its number: copied onto paper from here, a word is never cut or broken
                            (the widest of the list is 94 px at 320 px and 1.3x text). English in every language, so the
                            browser's page translation may not rewrite them (#1947 confirmation N-B). */}
                        <ol data-testid="seed-words" translate="no" className="notranslate m-0 p-0 list-none grid grid-cols-2 sm:grid-cols-3 gap-2">
                            {drawn.map((w, i) => (
                                <li key={i} aria-label={t('Word {n}: {word}', { n: i + 1, word: w })}
                                    className="min-w-0 flex flex-col items-center sm:flex-row sm:items-baseline sm:gap-1 px-1 sm:px-2 py-2 sm:py-2.5 rounded-xl bg-oat-50 dark:bg-nature-950/60 border border-nature-200 dark:border-nature-800">
                                    <span className="shrink-0 text-[11px] text-nature-600 dark:text-nature-300">{i + 1}.</span>
                                    <span className="text-sm font-semibold text-nature-950 dark:text-white">{w}</span>
                                </li>
                            ))}
                        </ol>
                        {/* Only ever yes: the account keeps the say-so and nothing takes it back here, so ticked it stays. */}
                        <label className="flex items-center gap-3 min-h-[48px] text-sm text-nature-950 dark:text-white cursor-pointer">
                            <input type="checkbox" data-testid="way-back-written-down" checked={kept} aria-disabled={kept}
                                onChange={() => { if (!kept) onKept(); }} className="shrink-0 w-6 h-6 accent-bp-commit-fill" />
                            <span className="min-w-0 break-words">{t(W.writtenDown)}</span>
                        </label>
                        <SheetButton look="plain" testid="way-back-copy" onClick={() => void copy()}>{copied ? t(W.copied) : t(W.copy)}</SheetButton>
                        <p data-testid="seed-copy-clears" className={NOTE}>
                            {keyLineWords(WEB_COPY_CLEARS_LINE)}{' '}
                            <span>{t("A keyboard's clipboard history or a clipboard shared with your other devices may keep a copy BeanPool can't clear.")}</span>
                        </p>
                    </>
                )}
                {/* Always here, so its question after the print dialog is still asked where that dialog put the page away. */}
                <RecoveryKitButton words={drawn} onKept={onKept} />
                {drawn && <SheetButton look="plain" testid="way-back-hide" onClick={putAway}>{t(W.hide)}</SheetButton>}
            </section>

            <section data-testid="way-back-sign-in" aria-labelledby="way-back-sign-in-title" className="space-y-3">
                <Heading id="way-back-sign-in-title" title={t(W.signInTitle)} good={signedIn === true}
                    state={!answer || answer.listed === undefined ? t('Checking…') : signedIn === null ? t("Couldn't check right now") : signedIn ? t(W.signInOn) : t(W.signInNone)} />
                {signIn}
            </section>
            {children}
        </div>
    );
}

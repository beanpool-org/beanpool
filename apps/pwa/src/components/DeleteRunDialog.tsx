/**
 * A delete that has been asked for, over the whole app (lib/delete-run.ts; review of #3520): "Deleting…" with nothing to press,
 * then what came of it in the same dialog, in core's words (@beanpool/core delete-account.ts), as the phone's alert says it.
 * App draws it beside every screen it can show, so no page, tab, notification or Back takes it away.
 *
 * While it is up it has the keys and the focus: Tab stays inside, focus that lands outside comes back, and Escape puts an
 * answer away but does nothing while the delete is out. App holds the node's alerts until it is done (SystemAlerts `held`).
 */
import { useEffect, useId, useRef } from 'react';
import { DELETE_ACCOUNT_WORDS, deletedButWords, deletedWords, notDoneWords, t, type DeleteAskNotDone, type DeleteSaid } from '@beanpool/core';
import { hostOf } from '../lib/delete-here';
import { cantTell, closeDeleteRun, holdBack, tryDeleteAgain, useDeleteRun, type DeleteRun } from '../lib/delete-run';
import { useLanguage } from '../lib/useLanguage';
import { keyLineWords } from './key-lines';
import { SheetButton } from './SignOutSheet';

/** This browser's own reason comes in English from its lib files (key-lines.ts); a community's own words stay as given. */
const inWords = (why: DeleteAskNotDone): DeleteAskNotDone => (why.kind === 'not-sent' ? { ...why, reason: keyLineWords(why.reason) } : why);

/** What came of it, in core's words. */
function saidOf({ plan, outcome }: DeleteRun): DeleteSaid {
    const here = hostOf(plan.here);
    switch (outcome?.kind) {
        case undefined: return { title: t(DELETE_ACCOUNT_WORDS.working), lines: [] };
        case 'deleted': return deletedWords(here, plan.kind === 'this-one' && outcome.held === 'same' ? [hostOf(plan.keeps.url)] : [], outcome.held === 'another');
        case 'deleted-but': return deletedButWords('browser', here, keyLineWords(outcome.reason), plan.kind === 'this-one');
        case 'not-done': return notDoneWords('browser', here, outcome.why.kind === 'still-unclear' ? { ...outcome.why, now: inWords(outcome.why.now) } : inWords(outcome.why));
    }
}

export function DeleteRunDialog() {
    const run = useDeleteRun();
    return run && <Dialog run={run} />;
}

function Dialog({ run }: { run: DeleteRun }) {
    useLanguage();
    const id = useId();
    const box = useRef<HTMLDivElement>(null);
    const title = useRef<HTMLHeadingElement>(null);

    useEffect(() => {
        const before = document.activeElement;
        const buttons = () => Array.from(box.current?.querySelectorAll('button') ?? []);
        // Ahead of whatever the page behind listens with (another dialog's Escape among them), so nothing there hears these keys.
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' && e.key !== 'Tab') return;
            e.preventDefault();
            e.stopPropagation();
            if (e.key === 'Escape') { closeDeleteRun(); return; }
            const stops = buttons();
            const at = stops.indexOf(document.activeElement as HTMLButtonElement);
            const next = e.shiftKey ? stops.at(at <= 0 ? -1 : at - 1) : stops[(at + 1) % stops.length];
            (next ?? title.current)?.focus();
        };
        const onFocusIn = (e: FocusEvent) => {
            if (box.current && !box.current.contains(e.target as Node)) title.current?.focus();
        };
        document.addEventListener('keydown', onKeyDown, true);
        document.addEventListener('focusin', onFocusIn, true);
        window.addEventListener('popstate', holdBack);
        return () => {
            document.removeEventListener('keydown', onKeyDown, true);
            document.removeEventListener('focusin', onFocusIn, true);
            window.removeEventListener('popstate', holdBack);
            // Back to where the member was, or to the first control of the page they are on now: never to nowhere.
            const to = before instanceof HTMLElement && before !== document.body && before.isConnected ? before : document.querySelector<HTMLElement>('main button');
            to?.focus();
        };
    }, []);
    // Read from its title as it comes up, and again when there is an answer.
    useEffect(() => { title.current?.focus(); }, [run.outcome]);

    const { outcome } = run;
    const said = saidOf(run);
    return (
        <div data-testid="delete-run" className="fixed inset-0 flex items-center justify-center p-4 bg-black/60" style={{ zIndex: 10000 }}>
            <div ref={box} role="dialog" aria-modal="true" aria-labelledby={id} aria-busy={!outcome}
                className="w-full max-w-sm max-h-full overflow-y-auto bg-white dark:bg-nature-900 text-nature-900 dark:text-white rounded-2xl p-5 border border-nature-200 dark:border-nature-700 shadow-2xl space-y-3 min-w-0">
                <h2 id={id} ref={title} tabIndex={-1} className="font-bold text-base m-0 break-words focus:outline-none">{said.title}</h2>
                <div role="alert" className="space-y-2">
                    {said.lines.map((line) => <p key={line} className="text-sm leading-relaxed m-0 break-words">{line}</p>)}
                </div>
                {outcome && outcome.kind !== 'deleted' && (
                    <div className="space-y-2 pt-1">
                        {cantTell(outcome) && <SheetButton look="danger" onClick={tryDeleteAgain}>{t('Try again')}</SheetButton>}
                        <SheetButton look="plain" onClick={closeDeleteRun}>{t('Close')}</SheetButton>
                    </div>
                )}
            </div>
        </div>
    );
}

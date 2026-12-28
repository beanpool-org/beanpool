/**
 * "Sign out of this browser" (components/SignOutSheet.tsx, lib/sign-out-facts.ts, slice AS2): what the community answers, the
 * sheet drawn, and each button; then the rule held to the "Your way back in" card's own (lib/home-cards.ts wayBackOf), over
 * every answer a community can give.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signOutSheet } from '@beanpool/core';
import * as api from '../lib/api';
import { wayBackAtHome, wayBackOf, type HomeAnswer } from '../lib/home-cards';
import type { BeanPoolIdentity } from '../lib/identity';
import { readSignOutFacts } from '../lib/sign-out-facts';
import { WAY_BACK_CHECK_MS } from '../lib/way-back-answer';
import { forgetWordsSaidForTests, keepWordsOnAccount } from '../lib/words-kept';
import { SettingsPage } from '../pages/SettingsPage';
import { openSettingsSection } from '../lib/settings-nav.test-support';
import { SignOutSheet } from './SignOutSheet';

vi.mock('../lib/api', async () => ({
    ...(await vi.importActual<typeof import('../lib/api')>('../lib/api')),
    getHome: vi.fn(), getSignInRecovery: vi.fn(), saveHomePreferences: vi.fn(async () => { throw new Error('offline'); }),
}));

// Settings' "Put your account on your phone", once the phone has it: its Remove from this browser alone (its own test draws the rest).
vi.mock('./BringToPhone', () => ({ BringToPhone: ({ onRemoveHere }: { onRemoveHere?: () => void }) => <button type="button" onClick={onRemoveHere}>Remove from this browser</button> }));

const WORDS = Array.from({ length: 12 }, (_, i) => `fake${i + 1}`);
const ME = { publicKey: 'me-pk', privateKey: 'not-a-key', callsign: 'Kim', mnemonic: WORDS } as unknown as BeanPoolIdentity;
const NO_WORDS = { publicKey: 'me-pk', privateKey: 'not-a-key', callsign: 'Kim' } as unknown as BeanPoolIdentity;

interface Says { wayBack?: 'words' | 'covered'; wordsKept?: boolean; steps?: boolean; safety?: boolean; rules?: 'words' | 'ordinary'; standing?: string }
const homeOf = (s: Says): HomeAnswer => ({
    generatedAt: '', profile: 'local', features: {}, layout: null,
    me: { joinedAt: '2026-11-01T00:00:00Z', interests: [], area: null, standing: s.standing ?? 'member', wayBack: s.wayBack, wordsKept: s.wordsKept, probation: s.rules ? { onProbation: true, rules: s.rules } : null },
    cards: { ...(s.safety ? { safety: { words: true, signInLinked: false } } : {}), ...(s.steps === undefined ? {} : { steps: { words: s.steps } }) },
}) as unknown as HomeAnswer;
function answers(home: Says | null, signIns: string[] | null) {
    vi.mocked(api.getHome).mockImplementation(async () => { if (!home) throw new Error('offline'); return { notModified: false, answer: homeOf(home), etag: null }; });
    vi.mocked(api.getSignInRecovery).mockResolvedValue(signIns);
}

beforeEach(() => { localStorage.clear(); forgetWordsSaidForTests(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("sign-out and the card, by one answer", () => {
    // A node's own answers: covered lists the sign-in; the words are said kept by the field, or by First steps' line on an older node.
    const ROWS: Says[] = (['words', 'covered'] as const).flatMap((wayBack) => [true, false, undefined].flatMap((wordsKept) => [true, false, undefined].flatMap((steps) =>
        [true, false].flatMap((safety) => (['words', 'ordinary', undefined] as const).map((rules) => ({ wayBack, wordsKept, steps, safety, rules }))))));

    it.each(ROWS)('%o', async (says) => {
        answers(says, says.wayBack === 'covered' ? ['google'] : []);
        const facts = await readSignOutFacts(ME);
        const ready = signOutSheet(facts).kind === 'ready';
        // Home's card reads the same: kept lets go quietly, known to be nothing brings the card, not known does neither.
        const { kind } = wayBackAtHome(homeOf(says));
        expect(ready).toBe(kind === 'kept');
        expect(wayBackOf(homeOf(says)).forThem).toBe(kind === 'nothing');
        // Ready only on something said: a sign-in listed, or the words kept by the node's word.
        const olderDoor = says.wordsKept === undefined && !says.safety && says.rules === 'words';
        expect(ready).toBe(says.wayBack === 'covered' || says.wordsKept === true || says.steps === true || olderDoor);
    });

    it.each(ROWS)('no list of sign-ins: ready only where the words are said kept, %o', async (says) => {
        answers(says, null);
        const facts = await readSignOutFacts(ME);
        // Home's own answer says it where there is none; which sign-in a linked one is, only the list says.
        expect(facts.signIns).toEqual(says.wayBack === 'words' ? [] : null);
        expect(signOutSheet(facts).kind === 'ready').toBe(facts.saidKept === true);
    });

    it('a visitor, an account taken down, or no answer: nothing is known, so it warns', async () => {
        for (const home of [null, { wordsKept: true, standing: 'visitor' }, { wordsKept: true, standing: 'suspended' }] as (Says | null)[]) {
            answers(home, null);
            expect(await readSignOutFacts(ME)).toMatchObject({ saidKept: null, signIns: null, canAddSignIn: false });
        }
    });

    it('a sign-in this app does not offer is no way back; two that it does are both named', async () => {
        answers({ wayBack: 'covered', wordsKept: false }, ['github']);
        expect(signOutSheet(await readSignOutFacts(ME)).kind).toBe('keep-words');
        answers({ wayBack: 'covered', wordsKept: false }, ['google', 'github', 'apple', 'google']);
        expect(signOutSheet(await readSignOutFacts(ME)).lines[1]).toBe('To come back, sign in with Google or Apple.');
    });

    it('the words said here and still owed to the community count', async () => {
        answers(null, null);
        await act(async () => { keepWordsOnAccount(ME.publicKey, 'test'); });
        expect(signOutSheet(await readSignOutFacts(ME)).kind).toBe('ready');
    });

    it('an ask that breaks outright is "could not check": the sheet still comes, and still lets go', async () => {
        vi.mocked(api.getHome).mockReturnValue(undefined as never);
        vi.mocked(api.getSignInRecovery).mockImplementation(() => { throw new Error('broken'); });
        const facts = await readSignOutFacts(ME);
        expect(facts).toMatchObject({ saidKept: null, signIns: null });
        expect(signOutSheet(facts).buttons.map((b) => b.action)).toContain('leave-anyway');
    });

    it('a community that never answers: the sheet waits its bound, then says it can not check', async () => {
        vi.useFakeTimers();
        vi.mocked(api.getHome).mockReturnValue(new Promise(() => {}));
        vi.mocked(api.getSignInRecovery).mockReturnValue(new Promise(() => {}));
        const asked = readSignOutFacts(ME);
        await vi.advanceTimersByTimeAsync(WAY_BACK_CHECK_MS);
        expect(await asked).toMatchObject({ saidKept: null, signIns: null });
    });
});

describe('the sheet', () => {
    const did = { words: vi.fn(), have: vi.fn(), out: vi.fn(), close: vi.fn() };
    const show = (who = ME, keepsNoCopies = false) => {
        for (const f of Object.values(did)) f.mockClear();
        render(<SignOutSheet identity={who} busy={false} keepsNoCopies={keepsNoCopies} onShowWords={did.words} onStillHave={did.have} onSignOut={did.out} onClose={did.close} />);
    };
    const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    const buttons = () => screen.getAllByRole('button').map((b) => b.textContent);

    it('nothing kept: the words first, and signing out only after the question', async () => {
        answers({ wayBack: 'words', wordsKept: false }, []);
        show();
        await waitFor(() => expect(screen.getByRole('heading', { name: 'Keep your 12 words first' })).toHaveFocus());
        expect(buttons()).toEqual(['Show my 12 words', 'I still have my 12 words', 'Sign out without them', 'Cancel']);
        press('Show my 12 words');
        expect(did.words).toHaveBeenCalledTimes(1);
        press('Sign out without them');
        expect(did.out).not.toHaveBeenCalled();
        await waitFor(() => expect(screen.getByRole('heading', { name: 'Sign out with no way back?' })).toHaveFocus());
        press('Go back');
        expect(screen.getByRole('heading', { name: 'Keep your 12 words first' })).toBeInTheDocument();
        press('Sign out without them');
        press('Sign out anyway');
        expect(did.out).toHaveBeenCalledTimes(1);
        // Never a word to type, and never the words themselves before they are asked for.
        expect(screen.queryByRole('textbox')).toBeNull();
        expect(document.body.textContent).not.toContain(WORDS[0]);
    });

    it('I still have my 12 words: kept on the account, and the sheet is the quiet one at once', async () => {
        answers({ wayBack: 'words', wordsKept: false }, []);
        show();
        await screen.findByText('Keep your 12 words first');
        press('I still have my 12 words');
        expect(did.have).toHaveBeenCalledTimes(1);
        expect(screen.getByText('To come back, you will need your 12 words.')).toBeInTheDocument();
        press('Sign out');
        expect(did.out).toHaveBeenCalledTimes(1);
    });

    it('no words here: a sign-in where the community takes one that brings the account back, never where it keeps no copies', async () => {
        answers({ wayBack: 'words', wordsKept: false, safety: true, rules: 'words' }, []);
        show(NO_WORDS);
        await screen.findByText('Keep a way back in first');
        expect(buttons()).toEqual(['Connect a sign-in', 'I still have my 12 words', 'Sign out anyway', 'Cancel']);
        cleanup();
        show(NO_WORDS, true);
        await screen.findByText('Keep a way back in first');
        expect(buttons()).toEqual(['I still have my 12 words', 'Sign out anyway', 'Cancel']);
    });

    it('in Settings: the words open at the tap, and Back returns to the sheet, which asks again', async () => {
        answers({ wayBack: 'words', wordsKept: false }, []);
        render(<SettingsPage identity={ME} onIdentityUpdated={() => {}} onBack={() => {}} themePreference="system" onThemePreferenceChange={() => {}} />);
        openSettingsSection('leaving');
        fireEvent.click(await screen.findByRole('button', { name: /Sign out of this browser/ }));
        await screen.findByText('Keep your 12 words first');
        expect(document.body.textContent).not.toContain(WORDS[0]);
        fireEvent.click(screen.getByTestId('sign-out-show-words'));
        expect(await screen.findByText(WORDS[0])).toBeInTheDocument();
        // Said kept on another device meanwhile.
        answers({ wayBack: 'words', wordsKept: true }, []);
        fireEvent.click(screen.getByRole('button', { name: '← Back to Settings' }));
        await waitFor(() => expect(screen.getByText('Sign out of this browser?')).toBeInTheDocument());
        expect(document.body.textContent).not.toContain(WORDS[0]);
    });

    it('in Settings: Remove from this browser, after the account went to a phone, opens the same sheet', async () => {
        answers({ wayBack: 'covered', wordsKept: false }, ['google']);
        render(<SettingsPage identity={ME} onIdentityUpdated={() => {}} onBack={() => {}} themePreference="system" onThemePreferenceChange={() => {}} />);
        openSettingsSection('beanpool');
        for (const more of screen.queryAllByRole('button', { name: /Use the phone app/ })) fireEvent.click(more);
        fireEvent.click(await screen.findByRole('button', { name: 'Remove from this browser' }));
        expect(await screen.findByText('Sign out of this browser?')).toBeInTheDocument();
        expect(screen.getByText('To come back, sign in with Google.')).toBeInTheDocument();
    });
});

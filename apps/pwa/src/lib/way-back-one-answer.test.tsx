/**
 * One answer to "is a way back kept, and which" (lib/way-back-answer.ts, slice AS5; the reviews of #3537). Settings' row, card
 * and screen, Home's card and First steps, the sign-out sheet and the delete panel all go by it, and none asks by itself. The
 * phone's twin is apps/native/utils/__tests__/way-back-one-answer.test.ts.
 *
 * What the community says is stubbed at fetch, so its refusals are read by the real lib/api.ts.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signOutSheet } from '@beanpool/core';
import { SettingsPage } from '../pages/SettingsPage';
import { backInSettings, openSettingsSection } from './settings-nav.test-support';
import { stepLines, wayBackAtHome, wayBackOf, type HomeAnswer } from './home-cards';
import { generateIdentity, type BeanPoolIdentity } from './identity';
import { readSignOutFacts } from './sign-out-facts';
import { resetCommunityInfoOnce } from './visitor-lobby-gate';
import { readWayBack, WAY_BACK_CHECK_MS } from './way-back-answer';
import { forgetWordsSaidForTests, keepWordsOnAccount } from './words-kept';

type Answer = { status: number; body: unknown } | 'silent' | 'never';
/** What the community answers to Home and to its list of copies, and everything this page asked it. */
const node = { home: 'silent' as Answer, list: 'silent' as Answer, asked: [] as string[] };
const reply = async (a: Answer) => {
    if (a === 'never') return new Promise<Response>(() => {});
    if (a === 'silent') throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(a.body), { status: a.status, headers: { 'Content-Type': 'application/json' } });
};
const refusal = (status: number, code?: string): Answer => ({ status, body: { error: 'No.', ...(code ? { code } : {}) } });

let me: BeanPoolIdentity;
const homeOf = (over: Partial<NonNullable<HomeAnswer['me']>>, cards: object = {}): HomeAnswer => ({
    generatedAt: '', profile: 'local', features: {}, layout: null, cards,
    me: { joinedAt: '2026-11-01T00:00:00Z', isKeeper: false, interests: [], area: null, firstOffer: false, standing: 'member', probation: null, ...over },
}) as unknown as HomeAnswer;

beforeEach(async () => {
    localStorage.clear();
    forgetWordsSaidForTests();
    resetCommunityInfoOnce();
    Object.assign(node, { home: 'silent', list: 'silent', asked: [] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/home')) { node.asked.push('home'); return reply(node.home); }
        if (url.includes('/api/recovery/shares/status')) { node.asked.push('list'); return reply(node.list); }
        throw new TypeError('Failed to fetch');
    }));
    me ??= await generateIdentity('Bea');
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** What Settings draws once the answer is in: its row's line, and its card. */
async function settings() {
    render(<SettingsPage identity={me} onIdentityUpdated={() => {}} onBack={() => {}} themePreference="system" onThemePreferenceChange={() => {}} />);
    const line = () => screen.queryByTestId('settings-way-back-line')?.textContent ?? null;
    // Both are asked once, as Settings opens: the card over the index, the line in the section's row.
    openSettingsSection('account');
    await waitFor(() => expect(line()).not.toBe('Checking…'));
    // The amber dot beside "Not kept safe yet" is drawn, never read out.
    const said = line()?.replace(/^● /, '') ?? null;
    backInSettings();
    const drawn = { line: said, card: !!screen.queryByTestId('one-way-back-settings') };
    cleanup();
    return drawn;
}

describe('every place says the same of the same answers', () => {
    const LISTS: ReadonlyArray<readonly string[] | null> = [[], ['google'], ['google', 'apple'], null];
    const ROWS = ([true, false, undefined, null] as const).flatMap((said) => LISTS.flatMap((list) => (['words', 'covered'] as const).flatMap((linked) =>
        (['no', 'just now', 'not heard yet'] as const).map((here) => ({ said, list, linked, here })))))
        // One table answers both: a list that came names a sign-in exactly where Home says one is linked.
        .filter((r) => r.list === null || (r.list.length > 0) === (r.linked === 'covered'));

    it.each(ROWS)('the account said kept: $said, listed: $list, Home says $linked, said in this browser: $here', async ({ said, list, linked, here }) => {
        const answer = homeOf({ wayBack: linked, ...(typeof said === 'boolean' ? { wordsKept: said } : {}) }, { steps: { joinedAt: null, words: said === true } });
        // null: the community doesn't answer at all.
        if (said !== null) node.home = { status: 200, body: answer };
        if (list) node.list = { status: 200, body: { enrolledSso: list } };
        if (here !== 'no') keepWordsOnAccount(me.publicKey, 'test');
        // A page opened since, before the community heard it.
        if (here === 'not heard yet') forgetWordsSaidForTests();

        const saidKept = here !== 'no' || said === true ? true : said === false ? false : null;
        const none = list ? list.length === 0 : said !== null && linked === 'words';
        const kind = saidKept === true || !!list?.length ? 'kept' : saidKept === false && none ? 'nothing' : 'unknown';

        const now = await readWayBack(me);
        expect(now.kind).toBe(kind);

        const shown = await settings();
        expect(shown.card).toBe(kind === 'nothing');
        expect(shown.line).toBe(kind === 'nothing' ? 'Not kept safe yet' : kind === 'unknown' ? null
            : [saidKept && '12 words kept safe', list?.includes('google') && 'Google sign-in', list?.includes('apple') && 'Apple sign-in'].filter(Boolean).join(' · '));

        // The sheet lets go quietly on the same word alone.
        expect(signOutSheet(await readSignOutFacts(me)).kind === 'ready').toBe(kind === 'kept');

        if (said === null) return;
        // Home asks nothing more: its own answer says it, and it warns exactly where Settings does.
        const heard = wayBackOf(answer, here !== 'no');
        expect(heard.forThem).toBe(kind === 'nothing');
        const steps = stepLines(answer, [], here !== 'no').find((l) => l.key === 'words');
        if (steps) expect(steps.done).toBe(saidKept === true);
        else expect(wayBackAtHome(answer, here !== 'no').kind).toBe('kept');
    });

    it('the words said on the screen: the row, the card and the sheet all go by it at once, before the community has heard', async () => {
        node.home = { status: 200, body: homeOf({ wayBack: 'words', wordsKept: false }) };
        node.list = { status: 200, body: { enrolledSso: [] } };
        render(<SettingsPage identity={me} onIdentityUpdated={() => {}} onBack={() => {}} themePreference="system" onThemePreferenceChange={() => {}} />);
        fireEvent.click(await screen.findByTestId('one-way-back-kept'));
        expect(screen.queryByTestId('one-way-back-settings')).toBeNull();
        openSettingsSection('account');
        expect(screen.getByTestId('settings-way-back-line').textContent).toBe('12 words kept safe');
        fireEvent.click(screen.getByTestId('settings-way-back'));
        expect(screen.getByTestId('way-back-words')).toHaveTextContent('✓ Kept safe');
        fireEvent.click(screen.getByRole('button', { name: '← Back to Settings' }));
        backInSettings();
        openSettingsSection('leaving');
        fireEvent.click(await screen.findByRole('button', { name: /Sign out of this browser/ }));
        expect(await screen.findByText('Sign out of this browser?')).toBeInTheDocument();
        expect(wayBackOf(homeOf({ wayBack: 'words', wordsKept: false }), true).forThem).toBe(false);
    });
});

describe('what counts as an answer', () => {
    // Review of #3537, round 3: an account deleted at a community was read as "no answer", so nobody warned again.
    it.each([
        ['the account there was deleted or removed', 403, 'account_closed', 'nothing'],
        ['the account there moved to a new key', 403, 'key_invalidated', 'nothing'],
        ['only a visitor there', 403, 'not_a_member', 'nothing'],
        ['a refusal that says nothing of the account', 403, undefined, 'unknown'],
        ['another refusal', 403, 'members_only', 'unknown'],
        ["a request it couldn't check", 401, 'account_closed', 'unknown'],
        ["copies it can't open now", 503, undefined, 'unknown'],
        ['asked too often', 429, 'rate_limited', 'unknown'],
    ] as const)('%s (%i %s) is %s, in Settings and on the sheet', async (_what, status, code, expected) => {
        node.home = refusal(status, code);
        node.list = refusal(status, code);
        expect((await readWayBack(me)).kind).toBe(expected);
        const shown = await settings();
        expect(shown).toEqual({ line: expected === 'nothing' ? 'Not kept safe yet' : null, card: expected === 'nothing' });
        // The member's own word still counts: the words open the account wherever it is.
        keepWordsOnAccount(me.publicKey, 'test');
        expect((await readWayBack(me)).kind).toBe('kept');
    });

    it.each([
        ['account_closed', 'nothing'], ['key_invalidated', 'nothing'], ['not_a_member', 'nothing'], ['members_only', 'unknown'], [undefined, 'unknown'],
    ] as const)("the list alone refused (403 %s), where Home doesn't say of a sign-in: %s", async (code, expected) => {
        node.home = { status: 200, body: homeOf({ wordsKept: false }) };
        node.list = refusal(403, code);
        expect((await readWayBack(me)).kind).toBe(expected);
    });

    it.each([{ how: 'silent', says: 'fails' }, { how: 'never', says: 'never comes' }] as const)('an answer that $says is not known after its bound: nobody warns, nobody says it is kept', async ({ how }) => {
        node.home = how;
        node.list = how;
        vi.useFakeTimers();
        const asked = readWayBack(me);
        await vi.advanceTimersByTimeAsync(WAY_BACK_CHECK_MS);
        expect(await asked).toEqual({ saidKept: null, signIns: null, kind: 'unknown', listed: null, canAddSignIn: false });
    });

    it('a sign-in this app no longer offers brings nothing back here, so it is not said to be kept', async () => {
        node.home = { status: 200, body: homeOf({ wayBack: 'covered', wordsKept: false }) };
        node.list = { status: 200, body: { enrolledSso: ['github'] } };
        expect(await readWayBack(me)).toMatchObject({ signIns: [], kind: 'nothing', listed: ['github'] });
    });
});

// What each place reads, from its source: a new ask of its own would bring back two places that say two things.
describe('nobody asks by itself', () => {
    const SRC = path.resolve(__dirname, '..');
    const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$|test-support/.test(f)).map((f) => f.split(path.sep).join('/'));
    const code = (file: string) => readFileSync(path.join(SRC, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    /** Every ask, and every read of the member's word or the community's, with the only files that may make it. */
    const ASKS: [string, RegExp, string[]][] = [
        ["the community's list of copies", /\bgetSignInRecovery\(|\(getSignInRecovery\)/, ['lib/api.ts', 'lib/way-back-answer.ts']],
        ["Home's answer, asked for this alone", /cards: \['safety'\]/, ['lib/way-back-answer.ts']],
        ["the account's word", /(?<!\bW)\.wordsKept\b/, ['lib/home-cards.ts']],
        ["Home's word on a sign-in", /\bme\??\.wayBack\b/, ['lib/home-cards.ts']],
        ['what was said in this browser and is owed', /\bwordsKeptOwed\(/, ['lib/words-kept.ts']],
        ['what was said in this browser', /\bwordsSaidHere\(/, ['lib/words-kept.ts', 'lib/way-back-answer.ts', 'pages/HomePage.tsx', 'components/OneWayBack.tsx']],
        ['the answer itself', /\breadWayBack\(/, ['lib/way-back-answer.ts', 'lib/sign-out-facts.ts', 'pages/SettingsPage.tsx']],
    ];

    it.each(ASKS)('%s', (_what, ask, may) => {
        expect(files.length).toBeGreaterThan(100);
        expect(files.filter((f) => ask.test(code(f))).sort()).toEqual([...may].sort());
    });

    it.each([
        ['pages/HomePage.tsx', /home=\{wayBackOf\(/],
        ['pages/SettingsPage.tsx', /home=\{wayBackInSettings\(wayBack\)\}/],
        ['pages/SettingsPage.tsx', /ask=\{checkWayBack\}/],
        ['pages/SettingsPage.tsx', /answer=\{wayBack\}/],
        ['components/SignOutSheet.tsx', /readSignOutFacts\(/],
    ] as const)('%s reads the one answer: %s', (file, reads) => {
        expect(code(file)).toMatch(reads);
    });

    it('the delete panel says only whether the words are in this browser, never that a way back is kept', () => {
        expect(code('components/DeleteAccountPanel.tsx')).not.toMatch(/saidKept|signIns|kept safe|wayBack/i);
    });
});

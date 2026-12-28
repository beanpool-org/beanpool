/**
 * Settings → Your way back in: whether a sign-in also brings this account back (G11-c), read from the node's own list,
 * on the one row and its screen (slice AS5). Both states, and the case where the node could not be asked, which says so
 * rather than guess. A browser restored from a copy without words has none stored: it is never told to rely on, save or
 * view its 12 words, and each place that promised them (the sign-in's block, the words' own; signing out has its own
 * sheet, components/SignOutSheet.test.tsx) says what is true.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsPage } from './SettingsPage';
import { backInSettings, openSettingsSection } from '../lib/settings-nav.test-support';
import * as api from '../lib/api';
import { SIGN_IN_COPY_OPENERS, SIGN_IN_COPY_WORDS_ONLY, waysBackWithoutWords } from '../components/SignInRecoveryLine';
import { resetCommunityInfoOnce } from '../lib/visitor-lobby-gate';
import { ONE_WAY_BACK_WORDS } from '../components/OneWayBack';

vi.mock('../lib/api', async () => {
    const actual = await vi.importActual('../lib/api');
    return {
        ...actual,
        getNotificationPreferences: vi.fn(async () => ({})),
        getMemberPreferences: vi.fn(async () => ({})),
        getMemberProfile: vi.fn(async () => ({})),
        getNodeStats: vi.fn(async () => null),
        getCommunityHealth: vi.fn(async () => ({})),
        getSignInRecovery: vi.fn(async () => null),
        // The node's info (lib/features.ts useCommunityInfo): unread, as a node that can't be asked, unless a test says.
        getCommunityInfo: vi.fn(async () => { throw new Error('not asked'); }),
    };
});

const WORDS = ['abandon', 'ability', 'able', 'about', 'above', 'absent', 'absorb', 'abstract', 'absurd', 'abuse', 'access', 'accident'];
const identity: any = { publicKey: 'me-pk', privateKey: 'priv', callsign: 'Me', mnemonic: WORDS };
// Restored from a copy that carried no words, or whose words did not re-derive the key (web-restore.ts
// openRestoredAccount): saved without `mnemonic`, and the node still lists the sign-in.
const noWordsIdentity: any = { publicKey: 'me-pk', privateKey: 'priv', callsign: 'Me' };

function renderSettings(who: any = identity) {
    render(<SettingsPage identity={who} onIdentityUpdated={() => {}} onBack={() => {}} themePreference="system" onThemePreferenceChange={() => {}} />);
}
/** Settings, and in it the one row's screen, where the sign-in's block is. */
function renderWayBack(who: any = identity) {
    renderSettings(who);
    openSettingsSection('account');
    fireEvent.click(screen.getByTestId('settings-way-back'));
}
const signInBlock = () => screen.getByTestId('way-back-sign-in');
/** What the row says is kept, on the way back to the menu. */
async function rowLine() {
    fireEvent.click(screen.getByRole('button', { name: '← Back to Settings' }));
    return (await screen.findByTestId('settings-way-back')).querySelector('[data-testid="settings-way-back-line"]')?.textContent ?? null;
}

beforeEach(() => {
    localStorage.clear();
    resetCommunityInfoOnce();
});
afterEach(() => {
    vi.mocked(api.getSignInRecovery).mockReset();
    vi.mocked(api.getCommunityInfo).mockReset();
    vi.mocked(api.getCommunityInfo).mockImplementation(async () => { throw new Error('not asked'); });
});

describe('Settings: sign-in recovery', () => {
    it('connected: says which sign-in, and the row says it is a way back', async () => {
        vi.mocked(api.getSignInRecovery).mockResolvedValue(['google']);
        renderWayBack();
        const line = await screen.findByTestId('signin-recovery');
        expect(signInBlock()).toHaveTextContent('A sign-in✓ Connected');
        expect(line).toHaveTextContent('Signing in with Google also brings this account back, as your 12 words do.');
        // Recovery seal S3 (card sso-copy-lock, D-2 = a): who can open the copy, under the connected sign-in.
        expect(SIGN_IN_COPY_OPENERS).toBe("The people who run your community's server can open the copy of your account kept for your sign-in, because their server checks your sign-in. A stolen copy of the server's database can't.");
        expect(SIGN_IN_COPY_WORDS_ONLY).toBe('If you would rather nobody but you could get in, use only your 12 words.');
        expect(screen.getByTestId('signin-recovery-openers').textContent).toBe("The people who run your community's server can open the copy of your account kept for your sign-in, because their server checks your sign-in. A stolen copy of the server's database can't. If you would rather nobody but you could get in, use only your 12 words.");
        expect(line).toContainElement(screen.getByTestId('signin-recovery-openers'));
        // The words are never said to be the only way, and the row on the menu names the sign-in.
        expect(document.body.textContent).not.toMatch(/\bonly\b way/);
        expect(await rowLine()).toBe('Google sign-in');
    });

    it('connected, but this browser has no 12 words: who can open the copy, and never "use only your 12 words"', async () => {
        vi.mocked(api.getSignInRecovery).mockResolvedValue(['google']);
        renderWayBack(noWordsIdentity);
        const line = await screen.findByTestId('signin-recovery');
        expect(signInBlock()).toHaveTextContent('A sign-in✓ Connected');
        expect(screen.getByTestId('signin-recovery-openers').textContent).toBe(SIGN_IN_COPY_OPENERS);
        expect(line).not.toHaveTextContent(/12 words\./);
        expect(line).not.toHaveTextContent(/use only your/);
        // What is true: the sign-in brings it back, the words aren't here, and written down they still work.
        expect(screen.getByTestId('signin-recovery-way-back').textContent).toBe(
            "Signing in with Google brings this account back. Your 12 words aren't saved in this browser. If you have them written down, they do too.");
        expect(line).not.toHaveTextContent(/as your 12 words do/);
    });

    it('two sign-ins (a phone connected another): both named', async () => {
        vi.mocked(api.getSignInRecovery).mockResolvedValue(['google', 'apple']);
        renderWayBack();
        expect(await screen.findByTestId('signin-recovery')).toHaveTextContent('Signing in with Google and Apple also brings this account back');
        expect(await rowLine()).toBe('Google sign-in · Apple sign-in');
    });

    it('not connected: says so, and the words are the way back', async () => {
        vi.mocked(api.getSignInRecovery).mockResolvedValue([]);
        renderWayBack();
        const line = await screen.findByTestId('signin-recovery');
        expect(signInBlock()).toHaveTextContent('A sign-inNot connected');
        expect(line).toHaveTextContent('Your 12 words are the way back to this account.');
        expect(screen.queryByTestId('signin-recovery-openers')).toBeNull();
        expect(line).not.toHaveTextContent(/can open the copy/);
    });

    // Vault rethink VR0: where the copy is, from the server's own list (the web app has no key vault client, so a copy the
    // phone app put at the vault is never on it, and the line never names the vault).
    it("connected: this community's server keeps the copy; not connected: it keeps none; both under the way back", async () => {
        vi.mocked(api.getSignInRecovery).mockResolvedValue(['google']);
        renderWayBack();
        const line = await screen.findByTestId('signin-recovery');
        const where = screen.getByTestId('signin-recovery-where');
        expect(where.textContent).toBe("This community's server keeps the copy of your account that your sign-in opens.");
        expect(line).toContainElement(where);
        expect(where.compareDocumentPosition(screen.getByTestId('signin-recovery-way-back')) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
        expect(where.compareDocumentPosition(screen.getByTestId('signin-recovery-openers')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(line).not.toHaveTextContent(/key vault|Iceland/);
        cleanup();

        vi.mocked(api.getSignInRecovery).mockResolvedValue([]);
        renderWayBack(noWordsIdentity);
        await screen.findByTestId('signin-recovery');
        expect(screen.getByTestId('signin-recovery-where').textContent).toBe("This community's server keeps no copy of your account that a sign-in opens.");
        cleanup();

        // A list naming only a sign-in the app no longer offers (an old GitHub copy): never "keeps no copy".
        vi.mocked(api.getSignInRecovery).mockResolvedValue(['github']);
        renderWayBack();
        await screen.findByTestId('signin-recovery');
        expect(screen.queryByTestId('signin-recovery-where')).toBeNull();
    });

    // Vault rethink VR2: a community whose rule is that it keeps no copies says so where the line says where the copy is.
    it("a community that keeps no copies: said with none here, and a copy from before stays until it's removed", async () => {
        const NONE = { memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local' as const, recoveryCopies: 'none' as const };
        vi.mocked(api.getCommunityInfo).mockResolvedValue(NONE);
        vi.mocked(api.getSignInRecovery).mockResolvedValue([]);
        renderWayBack();
        await waitFor(() => expect(screen.getByTestId('signin-recovery-where').textContent)
            .toBe("This community keeps no copies of members' accounts: your 12 words are your way back here."));
        cleanup();
        resetCommunityInfoOnce();

        vi.mocked(api.getCommunityInfo).mockResolvedValue(NONE);
        vi.mocked(api.getSignInRecovery).mockResolvedValue(['google']);
        renderWayBack();
        await waitFor(() => expect(screen.getByTestId('signin-recovery-where').textContent)
            .toBe("This community's server keeps the copy of your account that your sign-in opens. This community keeps no new copies now. This one stays until you remove it."));
        cleanup();
        resetCommunityInfoOnce();

        // `server` and `vault` read as before: the web app keeps its own copy on this server either way.
        vi.mocked(api.getCommunityInfo).mockResolvedValue({ ...NONE, recoveryCopies: 'server' });
        vi.mocked(api.getSignInRecovery).mockResolvedValue([]);
        renderWayBack();
        await screen.findByTestId('signin-recovery');
        await waitFor(() => expect(api.getCommunityInfo).toHaveBeenCalled());
        expect(screen.getByTestId('signin-recovery-where').textContent).toBe("This community's server keeps no copy of your account that a sign-in opens.");
    });

    // The same rule on the card a 12-words member sees here (components/OneWayBack.tsx): where this community keeps no
    // copies, its sign-in only lifts the limits, as the phone's add-a-sign-in sheet says.
    it("a community that keeps no copies: the one-way-back card's sign-in promises no copy and no way back", async () => {
        const NONE = { memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'global' as const, recoveryCopies: 'none' as const };
        // The card's word is the node's Home answer (lib/way-back-answer.ts): the 12-words door's own member, no sign-in.
        const wordsOnly = {
            notModified: false, etag: null,
            answer: {
                generatedAt: new Date().toISOString(), profile: 'global', features: {}, layout: null, cards: { safety: { words: true, signInLinked: false } },
                me: { joinedAt: null, isKeeper: false, interests: [], area: null, firstOffer: false, standing: 'member', wayBack: 'words', wordsKept: false,
                    probation: { onProbation: true, rules: 'words', keptPosts: 0, keptPostsNeeded: 3, ageEndsAt: null } },
            },
        } as unknown as api.HomeRead;
        const me = vi.spyOn(api, 'getHome').mockResolvedValue(wordsOnly);
        try {
            vi.mocked(api.getCommunityInfo).mockResolvedValue(NONE);
            vi.mocked(api.getSignInRecovery).mockResolvedValue([]);
            renderSettings();
            const card = await screen.findByTestId('one-way-back-settings');
            await waitFor(() => expect(within(card).getByTestId('add-sign-in')).toHaveTextContent(ONE_WAY_BACK_WORDS.whyNoCopies));
            expect(card).not.toHaveTextContent(/locks a copy|second way back/);
            cleanup();
            resetCommunityInfoOnce();

            // `server`: as before, a copy on this server that the people who run it can open.
            vi.mocked(api.getCommunityInfo).mockResolvedValue({ ...NONE, recoveryCopies: 'server' });
            renderSettings();
            const asBefore = await screen.findByTestId('one-way-back-settings');
            await waitFor(() => expect(api.getCommunityInfo).toHaveBeenCalled());
            expect(within(asBefore).getByTestId('add-sign-in')).toHaveTextContent(ONE_WAY_BACK_WORDS.why);
        } finally {
            me.mockRestore();
        }
    });

    it("the node could not be asked: it says so, nothing is said of a sign-in, and the row says nothing", async () => {
        vi.mocked(api.getSignInRecovery).mockResolvedValue(null);
        renderWayBack();
        await waitFor(() => expect(signInBlock()).toHaveTextContent("A sign-inCouldn't check right now"));
        expect(screen.queryByTestId('signin-recovery')).toBeNull();
        expect(await rowLine()).toBeNull();
        expect(screen.getByTestId('settings-way-back')).toHaveAccessibleName('Your way back in');
    });

    it('while the node is asked: "Checking…", on the row and on the screen, and never that nothing is kept', async () => {
        vi.mocked(api.getSignInRecovery).mockReturnValue(new Promise(() => {}));
        renderSettings();
        openSettingsSection('account');
        expect(screen.getByTestId('settings-way-back-line').textContent).toBe('Checking…');
        fireEvent.click(screen.getByTestId('settings-way-back'));
        expect(signInBlock()).toHaveTextContent('A sign-inChecking…');
        expect(document.body.textContent).not.toMatch(/Not kept safe yet|Not connected/);
    });

    it('with the words: not one of them on the row or the screen; the words screen shows them at the tap, English and marked never to translate', async () => {
        vi.mocked(api.getSignInRecovery).mockResolvedValue(['google']);
        renderWayBack();
        await screen.findByTestId('signin-recovery');
        expect(document.body.textContent).not.toMatch(/abandon|absorb|absurd|accident/);
        expect(screen.queryByTestId('seed-words')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Show my 12 words' }));
        expect(await screen.findByText('abandon')).toBeInTheDocument();
        expect(screen.getByLabelText("I've written them down")).not.toBeChecked();
        expect(screen.queryByTestId('seed-not-here')).toBeNull();
        // English in every language, and never rewritten by the browser's page translation (#1947 confirmation N-B).
        const grid = screen.getByTestId('seed-words');
        expect([...grid.querySelectorAll('li')].map((li) => li.lastElementChild!.textContent)).toEqual(WORDS);
        expect(grid).toHaveAttribute('translate', 'no');
        expect(grid).toHaveClass('notranslate');
    });

    describe('a browser without its 12 words', () => {
        it('connected: nothing asks for its words, and its block says they are not here', async () => {
            vi.mocked(api.getSignInRecovery).mockResolvedValue(['google']);
            renderWayBack(noWordsIdentity);
            await screen.findByTestId('signin-recovery');
            expect(screen.queryByRole('button', { name: 'Show my 12 words' })).toBeNull();
            expect(screen.queryByText('They open your account on any phone or computer.')).toBeNull();
            expect(screen.getByTestId('way-back-words')).toHaveTextContent('This browser has no copy of your 12 words.');
            expect(await rowLine()).toBe('Google sign-in');
        });

        it('not connected: the line says the words are not here, and what is left', async () => {
            vi.mocked(api.getSignInRecovery).mockResolvedValue([]);
            renderWayBack(noWordsIdentity);
            const line = await screen.findByTestId('signin-recovery');
            expect(signInBlock()).toHaveTextContent('A sign-inNot connected');
            expect(screen.getByTestId('signin-recovery-way-back').textContent).toBe(
                "Your 12 words aren't saved in this browser. If you have them written down, they bring your account back. If you don't, only a phone that has this account can.");
            expect(line).not.toHaveTextContent(/are the way back to this account/);
        });

        it('the node could not be asked: no line, and its block still says the words are not here', async () => {
            vi.mocked(api.getSignInRecovery).mockResolvedValue(null);
            renderWayBack(noWordsIdentity);
            await waitFor(() => expect(signInBlock()).toHaveTextContent("Couldn't check right now"));
            expect(screen.queryByTestId('signin-recovery')).toBeNull();
            expect(screen.getByTestId('seed-not-here')).toHaveTextContent('This browser has no copy of your 12 words.');
            expect(await rowLine()).toBeNull();
        });

        it.each([
            ['connected', ['google'], "If you have them written down, they bring your account back. If you don't, signing in with Google does."],
            ['not connected', [], "If you have them written down, they bring your account back. If you don't, only a phone that has this account can."],
            ['not known', null, 'If you have them written down, they bring your account back, and so does any sign-in connected to it.'],
        ] as const)('%s: the words screen says they can\'t be shown and what brings the account back, and asks to write down nothing', async (_, enrolled, wayBack) => {
            vi.mocked(api.getSignInRecovery).mockResolvedValue(enrolled as string[] | null);
            renderWayBack(noWordsIdentity);
            const box = await screen.findByTestId('seed-not-here');
            expect(waysBackWithoutWords(enrolled as string[] | null)).toBe(wayBack);
            expect(box).toHaveTextContent('This browser has no copy of your 12 words.');
            await waitFor(() => expect(box).toHaveTextContent(wayBack));
            expect(screen.queryByTestId('seed-words')).toBeNull();
            expect(screen.queryByLabelText("I've written them down")).toBeNull();
            expect(screen.queryByRole('button', { name: /^(Copy|Show my 12 words|Save a recovery kit.*)$/ })).toBeNull();
        });
    });
});

/*
 * The same account on a phone (DESIGN-global-entry-fable.md §D, slice W1): the sign-in card says how, and the sign-in's
 * line only where a sign-in brings the account back. And on a local community, the global community its node names
 * (§B.3), as a row of the BEANPOOL group. jsdom serves the page at localhost.
 */
describe('Settings: on your phone later, and the global community (W1)', () => {
    const OURS = { memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'global' as const,
        addresses: ['global.beanpool.org'], primaryAddress: 'global.beanpool.org', globalCommunityUrl: 'https://global.beanpool.org' };
    const LOCAL = { memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local' as const, addresses: ['localhost'] };
    const lines = () => Array.from(screen.getByTestId('signin-recovery-phone-later').querySelectorAll('p')).map((p) => p.textContent);

    it('at global.beanpool.org, connected: Global community and your 12 words, and Recover with Social; no Global community row', async () => {
        vi.mocked(api.getCommunityInfo).mockResolvedValue(OURS);
        vi.mocked(api.getSignInRecovery).mockResolvedValue(['google']);
        renderWayBack();
        const card = await screen.findByTestId('signin-recovery');
        await waitFor(() => expect(screen.getByTestId('signin-recovery-phone-later')).toHaveTextContent(/choose Global community/));
        expect(lines()).toEqual([
            'To use BeanPool on your phone later: install the app, tap I\'ve used BeanPool before, choose Global community and type your 12 words.',
            'If you joined with Google, Recover with Social works too.',
        ]);
        expect(card).toContainElement(screen.getByTestId('signin-recovery-phone-later'));
        await rowLine();
        backInSettings();
        openSettingsSection('beanpool');
        expect(screen.queryByTestId('settings-global-community')).toBeNull();
    });

    it('not connected: the words line alone, never Recover with Social', async () => {
        vi.mocked(api.getCommunityInfo).mockResolvedValue(OURS);
        vi.mocked(api.getSignInRecovery).mockResolvedValue([]);
        renderWayBack();
        await screen.findByTestId('signin-recovery');
        await waitFor(() => expect(screen.getByTestId('signin-recovery-phone-later')).toHaveTextContent(/choose Global community/));
        expect(lines()).toEqual(['To use BeanPool on your phone later: install the app, tap I\'ve used BeanPool before, choose Global community and type your 12 words.']);
        expect(document.body.textContent).not.toMatch(/Recover with Social/);
    });

    it('a browser without its 12 words is never told to type them: the sign-in line alone, saying how onto a phone', async () => {
        vi.mocked(api.getCommunityInfo).mockResolvedValue(OURS);
        vi.mocked(api.getSignInRecovery).mockResolvedValue(['google']);
        renderWayBack(noWordsIdentity);
        await screen.findByTestId('signin-recovery');
        await waitFor(() => expect(screen.getByTestId('signin-recovery-phone-later')).toHaveTextContent(/Recover with Social/));
        // Review 4302869392: on its own, never "works too" pointing at a line that isn't drawn.
        expect(lines()).toEqual(['To use BeanPool on your phone later: install the app, tap I\'ve used BeanPool before, then Recover with Social and sign in with Google.']);
    });

    it('a browser without its 12 words on a local community: the sign-in line names its address', async () => {
        vi.mocked(api.getCommunityInfo).mockResolvedValue(LOCAL);
        vi.mocked(api.getSignInRecovery).mockResolvedValue(['google']);
        renderWayBack(noWordsIdentity);
        await screen.findByTestId('signin-recovery');
        await waitFor(() => expect(screen.getByTestId('signin-recovery-phone-later')).toHaveTextContent(/Recover with Social/));
        expect(lines()).toEqual([
            `To use BeanPool on your phone later: install the app, tap I've used BeanPool before, then Recover with Social, sign in with Google and type this community's address, localhost:3000.`,
        ]);
    });

    it('a local community: its own address in the line, and the Global community row its node names, opening in a new tab', async () => {
        vi.mocked(api.getCommunityInfo).mockResolvedValue({ ...LOCAL, globalCommunityUrl: 'https://global.example.org' });
        vi.mocked(api.getSignInRecovery).mockResolvedValue([]);
        renderSettings();
        openSettingsSection('beanpool');
        const row = await screen.findByTestId('settings-global-community');
        expect(row).toHaveTextContent('Global community');
        expect(row).toHaveTextContent('global.example.org');
        expect(row.getAttribute('href')).toBe('https://global.example.org/');
        expect(row.getAttribute('target')).toBe('_blank');
        expect(row.getAttribute('rel')).toBe('noopener noreferrer');
        expect(row).toHaveAccessibleName('Global community, global.example.org, opens in a new tab');
        // What it is, under its address, and read as the link's description (mothership design §2.5, pick 1).
        const about = 'The global community is one community among many. Your own community runs on its own server and never needs it.';
        expect(row).toHaveTextContent(about);
        expect(row).toHaveAccessibleDescription(about);
        // jsdom serves the page at http://localhost:3000: the address keeps its port (review 4302869884).
        backInSettings();
        openSettingsSection('account');
        fireEvent.click(screen.getByTestId('settings-way-back'));
        await screen.findByTestId('signin-recovery-phone-later');
        expect(lines()).toEqual(["To use BeanPool on your phone later: install the app, tap I've used BeanPool before and type your 12 words and this community's address, localhost:3000."]);
    });

    it('a community served on a port of its own: the phone is told the port too, as the Node line says it (review 4302869884)', async () => {
        // Nothing here may reach a network: every call this page makes that isn't mocked is refused.
        vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
        localStorage.setItem('bp_node_url', 'https://mynode.example.org:8443');
        try {
            vi.mocked(api.getCommunityInfo).mockResolvedValue({ ...LOCAL, addresses: ['mynode.example.org'] });
            vi.mocked(api.getSignInRecovery).mockResolvedValue(['google']);
            renderWayBack();
            await screen.findByTestId('signin-recovery');
            await waitFor(() => expect(screen.getByTestId('signin-recovery-phone-later')).toHaveTextContent(/12 words/));
            expect(lines()).toEqual([
                "To use BeanPool on your phone later: install the app, tap I've used BeanPool before and type your 12 words and this community's address, mynode.example.org:8443.",
                'If you joined with Google, Recover with Social works too.',
            ]);
            cleanup();
            resetCommunityInfoOnce();

            // The same for a browser without its words, in the sign-in line that stands alone.
            renderWayBack(noWordsIdentity);
            await screen.findByTestId('signin-recovery');
            await waitFor(() => expect(screen.getByTestId('signin-recovery-phone-later')).toHaveTextContent(/Recover with Social/));
            expect(lines()).toEqual([
                "To use BeanPool on your phone later: install the app, tap I've used BeanPool before, then Recover with Social, sign in with Google and type this community's address, mynode.example.org:8443.",
            ]);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('a node that names no global community, or one that cannot be asked: no row, never a guess at ours', async () => {
        vi.mocked(api.getCommunityInfo).mockResolvedValue(LOCAL);
        vi.mocked(api.getSignInRecovery).mockResolvedValue([]);
        renderWayBack();
        await screen.findByTestId('signin-recovery');
        await waitFor(() => expect(api.getCommunityInfo).toHaveBeenCalled());
        await rowLine();
        backInSettings();
        openSettingsSection('beanpool');
        expect(screen.queryByTestId('settings-global-community')).toBeNull();
        cleanup();
        resetCommunityInfoOnce();

        vi.mocked(api.getCommunityInfo).mockRejectedValue(new Error('offline'));
        renderWayBack();
        await screen.findByTestId('signin-recovery');
        await rowLine();
        backInSettings();
        openSettingsSection('beanpool');
        expect(screen.queryByTestId('settings-global-community')).toBeNull();
        expect(document.querySelector('a[href*="global.beanpool.org"]')).toBeNull();
    });
});

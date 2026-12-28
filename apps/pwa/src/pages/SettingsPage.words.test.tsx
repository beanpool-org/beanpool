/**
 * Settings in the member's language (words S3, web sweep W3): the page drawn for real, every section and every screen it
 * opens, in the pseudo-locale (`xx`: every sentence accented, padded ~35 % and bracketed). Any text, screen-reader
 * label, title, placeholder or alert with letters outside a bracket bypassed t().
 *
 * Shown as written: what the member and their community wrote (a name, a bio, the page's address, version numbers), the
 * 12 words (English in every language: the account key is made from them), DELETE (what a member types to confirm:
 * the code compares it), the language list (each language in itself), the brand and beanpool.org, and the guide's
 * pages (English until slice S5). Sentences that key-path files build (lib/recovery-kit, components/SignInRecoveryLine)
 * are the join and recovery sweep's (W4): shown whole, as written, inside ours. W4 says lib/delete-here's and
 * lib/words-clipboard's through components/key-lines.ts, so the delete card and the copy line are held to xx here.
 *
 * And a language switch: choosing another language in Settings → Language redraws the page in it, live.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AREA_STEP_WORDS, AREA_TOWN_SEARCH_WORDS, NOMINATIM_SEARCH_URL, notDoneWords, t } from '@beanpool/core';
import { SettingsPage } from './SettingsPage';
import { openSettingsSection } from '../lib/settings-nav.test-support';
import { SETTINGS_SECTIONS, type SettingsSection } from '../lib/settings-sections';
import { DeleteRunDialog } from '../components/DeleteRunDialog';
import { resetDeleteRunForTest } from '../lib/delete-run';
import { NO_WORDS_HERE } from '../components/SignInRecoveryLine';
import { KIT_WEB_LABEL } from '../lib/recovery-kit';
import * as api from '../lib/api';
import { readMyArea, useNearbyLimits } from '../lib/member-area';
import { loadBlocklist, resetBlocklistForTests } from '../lib/blocklist';
import { backToEnglish, bracketed, showIn, xx } from '../words-xx.test-support';
import { AS_WRITTEN, LANGUAGE_LIST, LanguageRoot, bypassing, guideStrings } from '../words-w3.test-support';
import { webCatalog } from '../web-catalog.test-support';
/** The ru words as the web app shows them: its own catalog, then core's (web-catalog.test-support.ts). */
const ruWords = webCatalog('ru');

vi.mock('../lib/api', async () => {
    const actual = await vi.importActual('../lib/api');
    return {
        ...actual,
        getNotificationPreferences: vi.fn(async () => ({ notify_chat: 'true', notify_marketplace: 'true', notify_escrow: 'false', eventReminderOffsets: '[1440]' })),
        updateNotificationPreferences: vi.fn(async () => ({})),
        getMemberPreferences: vi.fn(async () => ({ holiday_mode: 'false', show_as_connection_in_common: 'true' })),
        getMemberProfile: vi.fn(async () => ({ publicKey: 'me-pk', callsign: 'Kim', avatar: null, bio: 'Grows beans by the river', contact: null })),
        updateMemberProfile: vi.fn(async () => ({})),
        getNodeStats: vi.fn(async () => ({ members: 14, posts: 30, transactions: 9 })),
        getCommunityHealth: vi.fn(async () => ({})),
        getSignInRecovery: vi.fn(async () => null),
        getFriends: vi.fn(async () => [{ publicKey: 'blocked-pk-0000000000000000' }]),
    };
});
// The delete asks whose account the store holds before it goes (lib/delete-here.ts accountHere): the member's here.
vi.mock('../lib/identity', async () => ({
    ...(await vi.importActual('../lib/identity')), loadIdentityStrict: vi.fn(async () => ({ publicKey: 'me-pk' })),
}));
vi.mock('../lib/blocklist', async () => {
    const actual = await vi.importActual('../lib/blocklist');
    return { ...actual, loadBlocklist: vi.fn(async () => ['blocked-pk-0000000000000000']) };
});
// Your area draws only on a community that syncs listings by area: the row and its screen once the limits are answered.
vi.mock('../lib/member-area', async () => {
    const actual = await vi.importActual('../lib/member-area');
    return { ...actual, useNearbyLimits: vi.fn(() => null), readMyArea: vi.fn(async () => null) };
});

const WORDS = ['abandon', 'ability', 'able', 'about', 'above', 'absent', 'absorb', 'abstract', 'absurd', 'abuse', 'access', 'accident'];
const identity: any = { publicKey: 'me-pk', privateKey: '11'.repeat(32), callsign: 'Kim', mnemonic: WORDS };
const RU = ruWords as Record<string, unknown>;
const ARCHETYPE = JSON.stringify({ primary: 'weaver', secondary: 'connector', mode: 'quick', updatedAt: '2026-10-01T00:00:00Z' });

/** What others wrote, and what is shown as written (see the note above). */
const OTHERS = [
    'Kim', 'K', 'me-pk…', 'Grows beans by the river', 'Blocked Bea', window.location.host, window.location.origin, 'blocked-pk-0000000000000000'.slice(0, 16),
    ...WORDS, 'DELETE', 'CALLSIGN', ...LANGUAGE_LIST, ...AS_WRITTEN,
    NO_WORDS_HERE, KIT_WEB_LABEL,
];

const said: string[] = [];
beforeEach(() => {
    localStorage.clear();
    said.length = 0;
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
    vi.spyOn(window, 'alert').mockImplementation((m?: unknown) => { said.push(String(m)); });
    vi.spyOn(window, 'confirm').mockImplementation((m?: string) => { said.push(String(m)); return false; });
    vi.mocked(useNearbyLimits).mockReturnValue(null);
    vi.mocked(loadBlocklist).mockImplementation(async () => ['blocked-pk-0000000000000000']);
    vi.mocked(readMyArea).mockResolvedValue(null);
    vi.mocked(api.getMemberProfile).mockImplementation(async (pk: string) => (pk === 'blocked-pk-0000000000000000'
        ? { publicKey: pk, callsign: 'Blocked Bea', avatar: null, bio: '', contact: null } as any
        : { publicKey: 'me-pk', callsign: 'Kim', avatar: null, bio: 'Grows beans by the river', contact: null } as any));
});
afterEach(() => {
    cleanup();
    resetDeleteRunForTest();
    sessionStorage.clear();
    backToEnglish();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

function renderSettings(props: Partial<Parameters<typeof SettingsPage>[0]> = {}) {
    return render(
        <LanguageRoot draw={() => (
            <>
                <SettingsPage identity={identity} onIdentityUpdated={() => {}} onBack={() => {}} themePreference="system" onThemePreferenceChange={() => {}}
                    onReRunSetup={() => {}} nodeVersion="1.2.29" {...props} />
                <DeleteRunDialog />
            </>
        )} />,
    );
}
/** Back to the index (in whatever language it is drawn) and into `section`. */
const goTo = (section: SettingsSection) => {
    for (let i = 0; i < 2 && !screen.queryByTestId('settings-index'); i++) fireEvent.click(screen.getByRole('button', { name: xx('← Back to Settings') }));
    openSettingsSection(section);
};
const unwrapped = (extra: string[] = []) => bypassing(document.body, { others: [...OTHERS, ...extra], said });
/** The button or link whose words are `english`, as the pseudo-locale draws them. */
const tap = async (english: string) => {
    const el = await screen.findByText((_, node) => !!node && /^(BUTTON|A)$/.test(node.tagName) && (node.textContent ?? '').includes(xx(english)));
    fireEvent.click(el);
};

describe('Settings in the pseudo-locale: every word on it came through t() (words W3)', () => {
    it('the index and every section: the header, every group and row, the toggles, Appearance, Language, the BeanPool rows', async () => {
        await showIn('xx');
        renderSettings();
        expect(await screen.findByText(xx('ACCOUNT & IDENTITY'))).toBeInTheDocument();
        expect(unwrapped()).toEqual([]);
        let words = bracketed();
        for (const section of SETTINGS_SECTIONS) {
            goTo(section);
            if (section === 'legal') await screen.findByText(`🤝 ${xx('Show me as a connection in common')}`);
            if (section === 'app') {
                expect(screen.getByRole('radiogroup', { name: xx('Appearance') })).toBeInTheDocument();
                expect(screen.getByRole('radio', { name: xx('Same as device') })).toBeInTheDocument();
            }
            words += bracketed();
            expect(unwrapped(), section).toEqual([]);
        }
        expect(words).toBeGreaterThan(40);
    });

    it('"BeanPool works in any browser: open <address> on any computer or phone": its words through t(), the address as written', async () => {
        await showIn('xx');
        renderSettings();
        goTo('beanpool');
        const line = await screen.findByTestId('settings-use-in-browser-line');
        expect(line.textContent).toBe(xx('BeanPool works in any browser: open {address} on any computer or phone').replace('{address}', window.location.origin));
        expect(screen.getByRole('button', { name: xx("Copy this community's link") }).textContent).toBe(xx('📋 Copy'));
        expect(unwrapped()).toEqual([]);
    });

    it('the working style card, once the member has taken the quiz', async () => {
        vi.mocked(api.getMemberProfile).mockResolvedValue({ publicKey: 'me-pk', callsign: 'Kim', avatar: null, bio: '', contact: null, archetype: ARCHETYPE } as any);
        await showIn('xx');
        renderSettings();
        goTo('style');
        expect(await screen.findByText(xx('9 Qs'))).toBeInTheDocument();
        expect(screen.getByText(xx('🌟 What you tend to enjoy'))).toBeInTheDocument();
        expect(unwrapped()).toEqual([]);
    });

    it('the 12 words: the screen\'s sentences translated, the words themselves English and marked never to translate', async () => {
        await showIn('xx');
        renderSettings();
        goTo('account');
        await tap('Your way back in');
        await tap('Show my 12 words');
        const grid = await screen.findByTestId('seed-words');
        await waitFor(() => expect(within(grid).getByText('accident')).toBeInTheDocument());
        expect([...grid.querySelectorAll('li')].map((li) => li.lastElementChild!.textContent)).toEqual(WORDS);
        expect(grid).toHaveAttribute('translate', 'no');
        expect(unwrapped()).toEqual([]);
    });

    it('Database Health, Notification Preferences and Advanced', async () => {
        await showIn('xx');
        renderSettings();
        goTo('system');
        await tap('Database Health & Stats');
        expect(await screen.findByText(xx('Community Members'))).toBeInTheDocument();
        expect(unwrapped()).toEqual([]);
        goTo('app');
        await tap('Notification Preferences');
        expect(await screen.findByText(xx('1 day before'))).toBeInTheDocument();
        expect(screen.getByText(xx('Off'))).toBeInTheDocument();
        expect(unwrapped()).toEqual([]);
        goTo('system');
        await tap('Advanced / Subsystem');
        expect(await screen.findByText(xx('Redeem Code'))).toBeInTheDocument();
        expect(unwrapped()).toEqual([]);
    });

    it('Blocked Members: a blocked member who is still a friend, and the confirm before removing them', async () => {
        await showIn('xx');
        renderSettings();
        goTo('legal');
        await tap('Manage Blocked Members');
        expect(await screen.findByText('Blocked Bea')).toBeInTheDocument();
        expect(await screen.findByText(xx('Still your friend. They can notice a removal.'))).toBeInTheDocument();
        await tap('Also remove from friends');
        expect(said.at(-1)).toBe(xx('Remove {name} from your friends? They stay blocked. They can notice a removal.').replace('{name}', 'Blocked Bea'));
        await tap('Unblock All');
        expect(unwrapped()).toEqual([]);
    });

    it('Your area: the screen, a failed reading, and its town box with a match and with the search down', async () => {
        const BYRON = { lat: '-28.6474', lon: '153.6120', display_name: 'Byron Bay, Byron Shire Council, New South Wales, Australia', name: 'Byron Bay', type: 'town' };
        let nominatimDown = false;
        vi.stubGlobal('fetch', vi.fn(async (url: string) => {
            if (!String(url).startsWith(NOMINATIM_SEARCH_URL)) return new Response('{}', { status: 404 });
            if (nominatimDown) throw new TypeError('Failed to fetch');
            return new Response(JSON.stringify([BYRON]), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }));
        vi.mocked(useNearbyLimits).mockReturnValue({ radiusKm: 100, max: 300 });
        vi.mocked(readMyArea).mockResolvedValue({ lat: -28.6, lng: 153.6 });
        await showIn('xx');
        renderSettings();
        goTo('app');
        await tap('Your area');
        const area = await screen.findByTestId('settings-area');
        expect(within(area).getByText(xx(AREA_STEP_WORDS.privacy))).toBeInTheDocument();
        expect(within(area).getByText(xx(AREA_STEP_WORDS.later))).toBeInTheDocument();
        expect(within(area).getByRole('button', { name: `📍 ${xx(AREA_STEP_WORDS.useLocation)}` })).toBeInTheDocument();
        expect(unwrapped()).toEqual([]);
        // jsdom has no geolocation: the browser can't share a location.
        fireEvent.click(within(area).getByTestId('area-use-location'));
        expect(await within(area).findByRole('alert')).toHaveTextContent(xx("This browser can't share a location. Type a town instead, or skip for now."));
        expect(unwrapped()).toEqual([]);
        fireEvent.click(within(area).getByTestId('area-type-town'));
        const box = within(area).getByLabelText(xx(AREA_TOWN_SEARCH_WORDS.label)) as HTMLInputElement;
        expect(box).toHaveAttribute('placeholder', xx(AREA_TOWN_SEARCH_WORDS.placeholder));
        fireEvent.change(box, { target: { value: 'Byron' } });
        fireEvent.keyDown(box, { key: 'Enter' });
        expect(await within(area).findByRole('option', { name: xx('Choose {place}').replace('{place}', BYRON.display_name) })).toBeInTheDocument();
        expect(unwrapped([BYRON.display_name, BYRON.name])).toEqual([]);
        // A fresh box (the lookup's 1 s floor is per box), with the search down.
        nominatimDown = true;
        fireEvent.click(within(area).getByTestId('area-type-town'));
        fireEvent.click(within(area).getByTestId('area-type-town'));
        const again = within(area).getByLabelText(xx(AREA_TOWN_SEARCH_WORDS.label)) as HTMLInputElement;
        fireEvent.change(again, { target: { value: 'Byron' } });
        fireEvent.keyDown(again, { key: 'Enter' });
        expect(await within(area).findByText(xx(AREA_TOWN_SEARCH_WORDS.unavailable))).toBeInTheDocument();
        expect(unwrapped()).toEqual([]);
    });

    it('Blocked Members when the community can\'t be reached: the list read\'s own sentence, in the member\'s language', async () => {
        // The real read, against a node that can't be reached (blocked members come from the community, never the browser).
        const actual = await vi.importActual<typeof import('../lib/blocklist')>('../lib/blocklist');
        vi.mocked(loadBlocklist).mockImplementation(actual.loadBlocklist);
        vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
        await showIn('xx');
        try {
            renderSettings();
            goTo('legal');
            await tap('Manage Blocked Members');
            expect(await screen.findByText(xx('Couldn’t load your blocked members from your community. Check your connection and try again.'))).toBeInTheDocument();
            expect(unwrapped()).toEqual([]);
        } finally {
            resetBlocklistForTests();
        }
    });

    it('Leaving: the sign-out sheet, its question and the delete panel, words only', async () => {
        await showIn('xx');
        renderSettings();
        expect(await screen.findByText(xx('Leaving'))).toBeInTheDocument();
        goTo('leaving');
        await tap('Sign out of this browser');
        expect(await screen.findByText(xx('Keep your 12 words first'))).toBeInTheDocument();
        expect(unwrapped()).toEqual([]);
        await tap('Sign out without them');
        expect(await screen.findByText(xx('Sign out with no way back?'))).toBeInTheDocument();
        expect(unwrapped()).toEqual([]);
        await tap('Go back');
        await tap('I still have my 12 words');
        expect(await screen.findByText(xx('To come back, you will need your 12 words.'))).toBeInTheDocument();
        expect(unwrapped()).toEqual([]);
        await tap('Cancel');
        await tap('Delete my account');
        // The name typed is the member's own, so it is in the sentence as written; DELETE is what the code compares.
        const box = await screen.findByLabelText(xx('Type your name, {name}, to delete your account').replace('{name}', 'Kim'));
        expect(box).toHaveAccessibleDescription(xx('Or type {word}.').replace('{word}', 'DELETE'));
        // What leaves this browser, and the key vault's copy: the page's own node is the only one, so the key goes.
        await screen.findByTestId('delete-vault-copy');
        expect(unwrapped()).toEqual([]);
    });

    it('Delete my account, answered by something that is no yes: what is known, in the member\'s language, redrawn on a switch', async () => {
        // The node answers the purge with a 2xx that isn't { ok: true }: nothing in this browser changes.
        vi.stubGlobal('fetch', vi.fn(async (url: unknown) => new Response('{}', { status: String(url).includes('/api/member/purge') ? 200 : 404 })));
        await showIn('xx');
        renderSettings();
        goTo('leaving');
        await tap('Delete my account');
        const box = await screen.findByLabelText(xx('Type your name, {name}, to delete your account').replace('{name}', 'Kim'));
        fireEvent.change(box, { target: { value: 'DELETE' } });
        await screen.findByTestId('delete-vault-copy');
        await act(async () => { fireEvent.click(screen.getByTestId('delete-button')); });
        // Said over the whole app (components/DeleteRunDialog.tsx), as App draws it beside Settings.
        const answer = await screen.findByRole('dialog', { name: xx('No clear answer') });
        expect(unwrapped()).toEqual([]);
        // Switched to English while it is shown: core's words, exactly.
        await showIn('en');
        const said = notDoneWords('browser', window.location.host, { kind: 'unreadable' });
        expect([...answer.querySelectorAll('h2, p')].map((el) => el.textContent)).toEqual([said.title, ...said.lines]);
        expect(bracketed()).toBe(0);
    });

    it('Suggest a change, the profile editor and the guide', async () => {
        await showIn('xx');
        renderSettings({ initialMode: 'suggest' });
        expect(await screen.findByText(xx('Suggest a change to BeanPool'))).toBeInTheDocument();
        expect(unwrapped()).toEqual([]);
        cleanup();
        renderSettings({ initialMode: 'profile' });
        expect(await screen.findByText(xx('Your Profile'))).toBeInTheDocument();
        expect(unwrapped()).toEqual([]);
        cleanup();
        renderSettings({ initialMode: 'guide' });
        expect(await screen.findByPlaceholderText(xx('Search the guide'))).toBeInTheDocument();
        expect(unwrapped(guideStrings())).toEqual([]);
    });

    it('the working style quiz from Settings: its intro, all nine questions and the result', async () => {
        await showIn('xx');
        renderSettings();
        goTo('style');
        await tap('⚡ Take 60s Quiz');
        expect(await screen.findByText(xx('Community Working Style'))).toBeInTheDocument();
        expect(unwrapped()).toEqual([]);
        fireEvent.click(screen.getByRole('button', { name: xx('Quick Spark: 9 questions, approx 1 minute. A 60-second snapshot of how you like to work.') }));
        const quiz = screen.getByRole('dialog');
        for (let i = 0; i < 9; i++) {
            expect(within(quiz).getByRole('progressbar')).toHaveTextContent(xx('Question {n} of {total}').replace('{n}', String(i + 1)).replace('{total}', '9'));
            expect(unwrapped()).toEqual([]);
            fireEvent.click(within(quiz).getAllByRole('radio')[0]);
        }
        expect(await screen.findByText(xx('Who you work well with'))).toBeInTheDocument();
        expect(unwrapped()).toEqual([]);
    });
});

describe('Settings in English and on a language switch', () => {
    it('in English nothing is bracketed, and the words are as they were', async () => {
        renderSettings();
        expect(await screen.findByText('ACCOUNT & IDENTITY')).toBeInTheDocument();
        expect(bracketed()).toBe(0);
        for (const [section, there] of [
            ['leaving', () => screen.getByText('Sign out of this browser')],
            ['legal', () => screen.getByText('🛡️ Privacy Policy')],
            ['app', () => screen.getByRole('radio', { name: 'Same as device' })],
        ] as const) {
            openSettingsSection(section);
            expect(there()).toBeInTheDocument();
            expect(bracketed()).toBe(0);
            fireEvent.click(screen.getByRole('button', { name: '← Back to Settings' }));
        }
    });

    it('choosing Русский in Settings → Language redraws Settings in Russian at once; any language redraws every section', async () => {
        renderSettings();
        openSettingsSection('app');
        const select = await screen.findByRole('combobox', { name: 'Language' });
        await act(async () => { fireEvent.change(select, { target: { value: 'ru' } }); });
        await waitFor(() => expect(document.documentElement.lang).toBe('ru'));
        expect(typeof RU['Language']).toBe('string');
        expect(await screen.findByRole('combobox', { name: RU['Language'] as string })).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: t('APP SETTINGS') })).toBeInTheDocument();
        // The same page, redrawn in another language without a reload: every section heading follows.
        await showIn('xx');
        fireEvent.click(screen.getByRole('button', { name: xx('← Back to Settings') }));
        for (const heading of ['ACCOUNT & IDENTITY', 'APP SETTINGS', 'LEGAL & PRIVACY', 'SYSTEM', 'Leaving', 'BEANPOOL']) {
            expect(screen.getByText(xx(heading))).toBeInTheDocument();
        }
        expect(screen.queryByText('ACCOUNT & IDENTITY')).toBeNull();
    });
});

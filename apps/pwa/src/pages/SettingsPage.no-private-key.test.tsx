/**
 * Settings never puts the member's private key on the page (slice AS1). "Raw Private Key · Reveal" under Advanced /
 * Subsystem drew it in full for every member, one click and no question, set to select itself for copying. Drawn for real
 * here: every screen Settings can open at, and Advanced with each of its buttons pressed. The rule for the rest of the web
 * app is lib/private-key-never-shown.test.ts.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsPage } from './SettingsPage';

vi.mock('../lib/api', async () => {
    const actual = await vi.importActual('../lib/api');
    return {
        ...actual,
        getNotificationPreferences: vi.fn(async () => ({})),
        getMemberPreferences: vi.fn(async () => ({})),
        getMemberProfile: vi.fn(async () => ({})),
        getNodeStats: vi.fn(async () => null),
        getCommunityHealth: vi.fn(async () => ({})),
    };
});

/** Not a key: words no key could be, so a page that holds them drew the account's `privateKey`. */
const FAKE_KEY = 'not-a-real-key-only-a-test';
const WORDS = 'legal winner thank year wave sausage worth useful legal winner thank yellow'.split(' '); // a BIP-39 test vector
const identity: any = { publicKey: 'a1'.repeat(32), privateKey: FAKE_KEY, callsign: 'Me', mnemonic: WORDS };
type Mode = NonNullable<Parameters<typeof SettingsPage>[0]['initialMode']>;
const MODES: Record<Mode, true> = {
    menu: true, profile: true, advanced: true, 'way-back': true, 'key-code': true, diagnostics: true, notifications: true, 'blocked-users': true, suggest: true, guide: true, area: true,
};
const open = (mode: Mode) => render(<SettingsPage identity={identity} onIdentityUpdated={() => {}} onBack={() => {}} themePreference="system" onThemePreferenceChange={() => {}} initialMode={mode} />);
/** The page as it stands: its words, its attributes and what its boxes hold. */
const page = () => [document.documentElement.outerHTML, ...[...document.querySelectorAll('input, textarea')].map((e) => (e as HTMLInputElement).value)].join('\n');
const settle = () => new Promise((done) => setTimeout(done, 20));

beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
    vi.spyOn(window, 'alert').mockImplementation(() => {});
    vi.spyOn(window, 'confirm').mockImplementation(() => false);
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("Settings never shows the member's private key", () => {
    it.each(Object.keys(MODES) as Mode[])('opened at %s', async (mode) => {
        open(mode);
        await settle();
        expect(document.body.textContent).not.toBe('');
        expect(page()).not.toContain(FAKE_KEY);
        expect(document.body.textContent).not.toMatch(/private key|secret seed/i);
    });

    it('Advanced, with each of its buttons pressed: no key, and the rest of the screen is still there', async () => {
        open('advanced');
        expect(await screen.findByText('🎟️ Redeem Invite Code')).toBeInTheDocument();
        const card = screen.getByRole('heading', { name: '⚙️ Advanced Settings' }).parentElement!;
        const buttons = within(card).getAllByRole('button').filter((b) => !/Back to Settings/.test(b.textContent ?? ''));
        expect(buttons.length).toBeGreaterThan(0);
        for (const b of buttons) {
            fireEvent.click(b);
            await settle();
            expect(page()).not.toContain(FAKE_KEY);
        }
        expect(screen.getByText('🎟️ Redeem Invite Code')).toBeInTheDocument();
    });
});

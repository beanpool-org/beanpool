/**
 * Settings' frame (DESIGN-market-small-screens-2612-fable.md §6, slice SM10): one row for who this is, then an index with a row
 * for each section. A section opens as its own page, with every row it held and none of another's; a page opened from it
 * comes back to it; and Back goes one step at a time. How it fits a 320 px screen is e2e/settings-320.mjs's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SettingsPage } from './SettingsPage';
import { backInSettings, openSettingsSection } from '../lib/settings-nav.test-support';
import { SETTINGS_SECTIONS, type SettingsSection } from '../lib/settings-sections';

vi.mock('../lib/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/api')>()),
    getMemberProfile: vi.fn(async () => ({ publicKey: 'ab'.repeat(32), callsign: 'Kim', avatar: null, bio: 'Grows beans', contact: null })),
    getMemberPreferences: vi.fn(async () => ({})),
    getNotificationPreferences: vi.fn(async () => ({})),
    getNodeStats: vi.fn(async () => null),
    getFriends: vi.fn(async () => []),
    getMyActiveRecoveryCollections: vi.fn(async () => ({ count: recovering.now.length, collections: recovering.now })),
}));
/** The recoveries of this account under way, as the community lists them. */
const recovering = vi.hoisted(() => ({ now: [] as any[] }));

const identity: any = { publicKey: 'ab'.repeat(32), privateKey: 'priv', callsign: 'Kim', mnemonic: ['abandon', 'ability'] };
const onBack = vi.fn();
const show = (over: Record<string, unknown> = {}) => render(
    <SettingsPage identity={identity} onIdentityUpdated={() => {}} onBack={onBack} themePreference="system" onThemePreferenceChange={() => {}}
        onReRunSetup={() => {}} nodeVersion="1.4.12" {...over} />,
);

beforeEach(() => { localStorage.clear(); onBack.mockClear(); recovering.now = []; vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 }))); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** What each section holds, by its rows' own words: the grouping the one long page had. */
const HOLDS: Record<SettingsSection, { heading: string; rows: string[] }> = {
    style: { heading: 'COMMUNITY WORKING STYLE', rows: ['⚡ Take 60s Quiz'] },
    account: { heading: 'ACCOUNT & IDENTITY', rows: ['Re-run Setup', 'Your way back in', 'My key code'] },
    app: { heading: 'APP SETTINGS', rows: ['Appearance', 'Language', 'Background pattern', 'Notification Preferences', 'Modern Map Pins', 'Holiday Mode'] },
    signs: { heading: 'A sign for your window or stall', rows: ['Make a window sign (A4)', 'Make a stall card (A6)'] },
    beanpool: { heading: 'BEANPOOL', rows: ['Help & how it works', 'beanpool.org', 'How this community works', 'Use the phone app'] },
    legal: { heading: 'LEGAL & PRIVACY', rows: ['Manage Blocked Members', 'Privacy Policy', 'Terms of Service & EULA', 'Child Safety Standards'] },
    system: { heading: 'SYSTEM', rows: ['Database Health & Stats', 'Advanced / Subsystem', 'Public Key'] },
    leaving: { heading: 'Leaving', rows: ['Sign out of this browser', 'Delete my account'] },
};
const words = (el: HTMLElement) => (el.textContent ?? '').replace(/\s+/g, ' ');

describe('Settings: an index, and a page for each section', () => {
    it('the first page: one row for who this is, with the photo, the name and Edit Profile; then the index, a row a section', () => {
        show();
        const who = screen.getByTestId('settings-identity');
        expect(words(who)).toContain('Kim');
        expect(within(who).getByRole('button', { name: /^✏️\sEdit Profile$/ })).toBeInTheDocument();
        expect(who.textContent).not.toMatch(/Public Key|Node:|Grows beans/);
        const rows = within(screen.getByTestId('settings-index')).getAllByRole('button');
        expect(rows.map((r) => r.getAttribute('data-testid'))).toEqual(SETTINGS_SECTIONS.map((s) => `settings-index-${s}`));
        SETTINGS_SECTIONS.forEach((s, i) => expect(words(rows[i])).toContain(HOLDS[s].heading));
        // Nothing of a section is on the first page, only its row.
        expect(screen.queryByTestId('settings-way-back')).toBeNull();
        expect(screen.queryByRole('switch')).toBeNull();
    });

    it.each(SETTINGS_SECTIONS)('%s: its own heading, every row it held and no other section’s, no photo row; Back to the index', async (section) => {
        show();
        openSettingsSection(section);
        const page = screen.getByTestId(`settings-section-${section}`);
        expect(within(page).getByRole('heading', { name: HOLDS[section].heading })).toBeInTheDocument();
        await waitFor(() => { for (const row of HOLDS[section].rows) expect(words(page)).toContain(row); });
        for (const other of SETTINGS_SECTIONS) {
            if (other === section) continue;
            for (const row of HOLDS[other].rows) expect(words(page), `${row}, of ${other}`).not.toContain(row);
        }
        expect(screen.queryByTestId('settings-identity')).toBeNull();
        expect(screen.queryByTestId('settings-index')).toBeNull();
        backInSettings();
        expect(screen.getByTestId('settings-index')).toBeInTheDocument();
        expect(onBack).not.toHaveBeenCalled();
    });

    it("the header's Back goes one step: a page to its section, the section to the index, the index out of Settings", async () => {
        show();
        openSettingsSection('account');
        fireEvent.click(screen.getByTestId('settings-way-back'));
        expect(await screen.findByTestId('way-back-screen')).toBeInTheDocument();
        const back = () => fireEvent.click(screen.getByRole('button', { name: '← Back' }));
        back();
        expect(screen.getByTestId('settings-section-account')).toBeInTheDocument();
        back();
        expect(screen.getByTestId('settings-index')).toBeInTheDocument();
        expect(onBack).not.toHaveBeenCalled();
        back();
        expect(onBack).toHaveBeenCalledTimes(1);
    });

    it("opened straight at a page (Home's card): the header's Back leaves Settings; Back to Settings goes to the index", async () => {
        show({ initialMode: 'way-back' });
        fireEvent.click(await screen.findByRole('button', { name: '← Back' }));
        expect(onBack).toHaveBeenCalledTimes(1);
        backInSettings();
        expect(screen.getByTestId('settings-index')).toBeInTheDocument();
        // From the index the same page is one step in, so Back is one step out.
        openSettingsSection('account');
        fireEvent.click(screen.getByTestId('settings-way-back'));
        fireEvent.click(screen.getByRole('button', { name: '← Back' }));
        expect(screen.getByTestId('settings-section-account')).toBeInTheDocument();
        expect(onBack).toHaveBeenCalledTimes(1);
    });

    // The one alert that can't wait: on the one long page it was always there (review of #3565).
    it.each(['menu', ...SETTINGS_SECTIONS] as const)('%s: someone is recovering this account, said once with its Stop', async (at) => {
        recovering.now = [{ collectionId: 'c1', requester: 'x', startedAt: new Date(Date.now() - 3600_000).toISOString() }];
        show();
        if (at !== 'menu') openSettingsSection(at);
        expect(await screen.findAllByRole('button', { name: 'Stop It Now' })).toHaveLength(1);
        expect(screen.getAllByText(/Someone is recovering your account/)).toHaveLength(1);
        expect(screen.queryByTestId('settings-index') !== null).toBe(at === 'menu');
    });

    it('a sign-out sheet left open is put away with its section', () => {
        show();
        openSettingsSection('leaving');
        fireEvent.click(screen.getByRole('button', { name: /Sign out of this browser/ }));
        expect(screen.getByTestId('sign-out-sheet')).toBeInTheDocument();
        backInSettings();
        openSettingsSection('leaving');
        expect(screen.queryByTestId('sign-out-sheet')).toBeNull();
        expect(screen.getByRole('button', { name: /Delete my account/ })).toBeInTheDocument();
    });

    it('the key with its Copy, and the two versions, are in System', () => {
        show();
        openSettingsSection('system');
        const block = screen.getByTestId('settings-key-and-versions');
        expect(within(block).getByTitle('Copy Public Key')).toBeInTheDocument();
        expect(words(block)).toContain('v1.4.12');
    });
});

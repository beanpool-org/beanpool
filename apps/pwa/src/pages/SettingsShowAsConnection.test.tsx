/**
 * Settings → Legal & Privacy → "Show me as a connection in common" (docs/trust-profile-and-trade-safety.md §2): on unless
 * turned off, read from and saved to the member's own preferences; a save the community didn't take is undone and said.
 * And "Show who invited me to other members" beside it (I3). Both save through core's settingSaver (review of #3448): two
 * taps whose saves both fail go back to what the community holds, never to the first tap's unsaved value.
 * The node's routes are mocked at lib/api; the server side is apps/server/src/test-trust-mutuals.ts T10.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SettingsPage } from './SettingsPage';
import { openSettingsSection } from '../lib/settings-nav.test-support';
import * as api from '../lib/api';

vi.mock('../lib/api', async () => {
    const actual = await vi.importActual('../lib/api');
    return {
        ...actual,
        getNotificationPreferences: vi.fn(async () => ({})),
        getMemberPreferences: vi.fn(async () => ({})),
        updateNotificationPreferences: vi.fn(async () => ({ success: true })),
        getProfilePrivacy: vi.fn(async () => ({ inviterShown: true })),
        setProfilePrivacy: vi.fn(async () => ({ success: true, inviterShown: true })),
        getMemberProfile: vi.fn(async () => ({})),
        getNodeStats: vi.fn(async () => null),
        getCommunityHealth: vi.fn(async () => ({})),
    };
});

const identity: any = { publicKey: 'a1'.repeat(32), privateKey: 'priv', callsign: 'Me' };
const open = () => { render(<SettingsPage identity={identity} onIdentityUpdated={() => {}} onBack={() => {}} themePreference="system" onThemePreferenceChange={() => {}} />); openSettingsSection('legal'); };
const toggle = () => screen.findByRole('switch', { name: 'Show me as a connection in common' });

beforeEach(() => {
    vi.mocked(api.getMemberPreferences).mockReset().mockResolvedValue({ show_as_connection_in_common: 'true' });
    vi.mocked(api.updateNotificationPreferences).mockReset().mockResolvedValue({ success: true });
    vi.mocked(api.getProfilePrivacy).mockReset().mockResolvedValue({ inviterShown: true });
    vi.mocked(api.setProfilePrivacy).mockReset().mockResolvedValue({ success: true, inviterShown: true });
});

/** A save whose answer the test gives later: `fail()` refuses it as a timeout would. */
function slowSave() {
    let fail!: () => void;
    const answer = new Promise<never>((_, reject) => { fail = () => reject(new Error('The request timed out.')); });
    return { answer, fail };
}
afterEach(() => vi.restoreAllMocks());

describe('Settings → Show me as a connection in common', () => {
    it('is on unless turned off, and turning it off saves false', async () => {
        open();
        const sw = await toggle();
        expect(sw).toHaveAttribute('aria-checked', 'true');
        fireEvent.click(sw);
        await waitFor(() => expect(api.updateNotificationPreferences).toHaveBeenCalledWith('a1'.repeat(32), { show_as_connection_in_common: false }));
        expect(sw).toHaveAttribute('aria-checked', 'false');
    });

    it('shows off when the member turned it off', async () => {
        vi.mocked(api.getMemberPreferences).mockResolvedValue({ show_as_connection_in_common: 'false' });
        open();
        expect(await toggle()).toHaveAttribute('aria-checked', 'false');
    });

    it('a save the community refused is undone and said', async () => {
        vi.mocked(api.updateNotificationPreferences).mockRejectedValue(new Error('Only a member of this community shows as a connection in common.'));
        open();
        const sw = await toggle();
        fireEvent.click(sw);
        expect(await screen.findByText('Only a member of this community shows as a connection in common.')).toBeInTheDocument();
        expect(sw).toHaveAttribute('aria-checked', 'true');
    });

    it('an older community that never says has no row', async () => {
        vi.mocked(api.getMemberPreferences).mockResolvedValue({ holiday_mode: 'false' });
        open();
        await waitFor(() => expect(api.getMemberPreferences).toHaveBeenCalled());
        expect(screen.queryByRole('switch', { name: 'Show me as a connection in common' })).toBeNull();
    });

    it('two taps whose saves both fail: back on, as the community holds, and said', async () => {
        const first = slowSave();
        const second = slowSave();
        vi.mocked(api.updateNotificationPreferences).mockReturnValueOnce(first.answer).mockReturnValueOnce(second.answer);
        open();
        const sw = await toggle();
        fireEvent.click(sw);
        expect(sw).toHaveAttribute('aria-checked', 'false');
        fireEvent.click(sw);
        expect(sw).toHaveAttribute('aria-checked', 'true');
        expect(vi.mocked(api.updateNotificationPreferences).mock.calls.map(([, one]) => one)).toEqual([
            { show_as_connection_in_common: false }, { show_as_connection_in_common: true },
        ]);
        first.fail();
        second.fail();
        expect(await screen.findByText('The request timed out.')).toBeInTheDocument();
        expect(sw).toHaveAttribute('aria-checked', 'true');
    });
});

describe('Settings → Show who invited me to other members', () => {
    const inviterSwitch = () => screen.findByRole('switch', { name: 'Show who invited me to other members' });

    it('turning it off saves false on its own route', async () => {
        open();
        const sw = await inviterSwitch();
        expect(sw).toHaveAttribute('aria-checked', 'true');
        fireEvent.click(sw);
        await waitFor(() => expect(api.setProfilePrivacy).toHaveBeenCalledWith(false));
        expect(sw).toHaveAttribute('aria-checked', 'false');
    });

    it('a save the community refused is undone and said', async () => {
        vi.mocked(api.setProfilePrivacy).mockRejectedValue(new Error('Not saved here.'));
        open();
        const sw = await inviterSwitch();
        fireEvent.click(sw);
        expect(await screen.findByText('Not saved here.')).toBeInTheDocument();
        expect(sw).toHaveAttribute('aria-checked', 'true');
    });

    it('two taps whose saves both fail: back on, as the community holds', async () => {
        const first = slowSave();
        const second = slowSave();
        vi.mocked(api.setProfilePrivacy).mockReturnValueOnce(first.answer).mockReturnValueOnce(second.answer);
        open();
        const sw = await inviterSwitch();
        fireEvent.click(sw);
        fireEvent.click(sw);
        expect(vi.mocked(api.setProfilePrivacy).mock.calls).toEqual([[false], [true]]);
        first.fail();
        second.fail();
        expect(await screen.findByText('The request timed out.')).toBeInTheDocument();
        expect(sw).toHaveAttribute('aria-checked', 'true');
    });
});

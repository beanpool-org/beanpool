/**
 * A value the app did not read is never saved back, on the web (bug + UX sweep B1, 23 Dec 2026: S1, S2; core no-blind-save.ts).
 *
 * One table walks every web form the sweep found saving what it never read: Edit profile, the profile wizard, and the
 * notification switches and reminder ticks. For each: a read that fails says "Couldn't load" with Try again and offers no
 * Save (nothing is sent), and a read that answers sends only what the member changed. A switch whose save fails goes back
 * and says "Not saved". The phone keeps the same rule (apps/native/app/(tabs)/settings.tsx; walked on its drawn screen in
 * apps/native/utils/__tests__/settings-words-render.test.ts, pinned in no-blind-save-phone.test.ts).
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfilePage } from './ProfilePage';
import { SettingsPage } from './SettingsPage';
import { ProfileSetup } from '../components/ProfileSetup';
import * as api from '../lib/api';

vi.mock('../components/OnboardingGuide', () => ({ OnboardingGuide: () => null }));
vi.mock('../components/ArchetypeQuizModal', () => ({ ArchetypeQuizModal: () => null }));
vi.mock('../lib/visitor-lobby-gate', () => ({ communityInfoOnce: vi.fn(async () => ({ features: { beans: false } })) }));
vi.mock('../lib/api', async () => {
    const actual = await vi.importActual('../lib/api');
    return {
        ...actual,
        getMemberProfile: vi.fn(),
        updateMemberProfile: vi.fn(async () => ({ success: true, profile: {} })),
        registerMember: vi.fn(async () => null),
        nodeAddress: vi.fn(() => 'https://riverside.example.test'),
        getNotificationPreferences: vi.fn(),
        updateNotificationPreferences: vi.fn(async () => ({ success: true })),
        getMemberPreferences: vi.fn(async () => ({})),
        getNodeStats: vi.fn(async () => null),
        getCommunityHealth: vi.fn(async () => ({})),
    };
});

const ME: any = { publicKey: 'me-pk', privateKey: 'priv', callsign: 'Rowan', createdAt: '2026-01-01T00:00:00.000Z' };
const PHOTO = 'data:image/jpeg;base64,/9j/held';
const HELD = {
    publicKey: ME.publicKey, callsign: 'Rowan', avatar: PHOTO, bio: 'Bakes on Fridays', role: 'member', archetype: null,
    joinedAt: '2026-01-01T00:00:00Z', contact: { value: '0400 000 000', visibility: 'friends' },
};
const READ_FAILED = "Couldn't load your profile. Check your connection and try again.";
const NOTIF_READ_FAILED = "Couldn't load your notification settings. Check your connection and try again.";

/** The fields a profile save named with a value: what the node would change. */
const profileSent = () => vi.mocked(api.updateMemberProfile).mock.calls.map(([, update]) =>
    Object.fromEntries(Object.entries(update).filter(([, v]) => v !== undefined)));

beforeEach(() => {
    localStorage.clear();
    vi.mocked(api.getMemberProfile).mockReset().mockResolvedValue(HELD as any);
    vi.mocked(api.updateMemberProfile).mockReset().mockResolvedValue({ success: true, profile: {} } as any);
    vi.mocked(api.getNotificationPreferences).mockReset().mockResolvedValue({ notify_chat: 'true', eventReminderOffsets: '[1440]' } as any);
    vi.mocked(api.updateNotificationPreferences).mockReset().mockResolvedValue({ success: true } as any);
    vi.spyOn(window, 'alert').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function openProfile() {
    render(<ProfilePage identity={ME} onBack={() => {}} />);
    await waitFor(() => expect(screen.queryByText('Loading profile...')).toBeNull());
}
async function saveProfile() {
    fireEvent.click(screen.getByText('Save Profile Changes'));
    await waitFor(() => expect(api.updateMemberProfile).toHaveBeenCalled());
}
async function openWizard() {
    render(<ProfileSetup identity={ME} onDone={() => {}} onIdentityUpdated={() => {}} />);
    await waitFor(() => expect(screen.queryByText('Loading profile...')).toBeNull());
}
async function openNotifications() {
    render(<SettingsPage identity={ME} onIdentityUpdated={() => {}} onBack={() => {}} themePreference="system" onThemePreferenceChange={() => {}} />);
    fireEvent.click(screen.getByText('Notification Preferences'));
    await waitFor(() => expect(screen.queryByText('Loading preferences...')).toBeNull());
}
const chatSwitch = () => screen.getByLabelText('Direct messages notifications');

interface Row { name: string; run: () => Promise<void> }

const ROWS: Row[] = [
    // ── Edit profile (S1) ──
    {
        name: 'Edit profile, the read fails: "Couldn\'t load" with Try again, no Save, nothing sent; Try again reads it',
        run: async () => {
            vi.mocked(api.getMemberProfile).mockRejectedValueOnce(new Error('502'));
            await openProfile();
            expect(screen.getByText(READ_FAILED)).toBeInTheDocument();
            expect(screen.queryByText('Save Profile Changes')).toBeNull();
            expect(screen.queryByLabelText('Bio')).toBeNull();
            fireEvent.click(screen.getByText('Try again'));
            expect(await screen.findByText('Save Profile Changes')).toBeInTheDocument();
            expect((screen.getByLabelText('Bio') as HTMLTextAreaElement).value).toBe('Bakes on Fridays');
            expect(api.updateMemberProfile).not.toHaveBeenCalled();
        },
    },
    {
        name: 'Edit profile, only the name changed: no photo, bio or contact in the save',
        run: async () => {
            await openProfile();
            fireEvent.change(screen.getByLabelText('Callsign ✏️'), { target: { value: 'Rowan B' } });
            await saveProfile();
            expect(profileSent()).toEqual([{ callsign: 'Rowan B' }]);
        },
    },
    {
        name: 'Edit profile, Save with nothing changed: not even the name this browser holds is sent back',
        run: async () => {
            await openProfile();
            await saveProfile();
            expect(profileSent()).toEqual([{}]);
        },
    },
    {
        name: 'Edit profile, the bio edited: the bio alone',
        run: async () => {
            await openProfile();
            fireEvent.change(screen.getByLabelText('Bio'), { target: { value: 'Bakes on Saturdays' } });
            await saveProfile();
            expect(profileSent()).toEqual([{ bio: 'Bakes on Saturdays' }]);
        },
    },
    {
        name: 'Edit profile, Remove photo: the photo alone, as null',
        run: async () => {
            await openProfile();
            fireEvent.click(screen.getByText('Remove photo'));
            await saveProfile();
            expect(profileSent()).toEqual([{ avatar: null }]);
        },
    },
    // ── The profile wizard (S1) ──
    {
        name: 'the wizard, the read fails: "Couldn\'t load" with Try again, no steps, nothing sent',
        run: async () => {
            vi.mocked(api.getMemberProfile).mockRejectedValueOnce(new Error('timeout'));
            await openWizard();
            expect(screen.getByText(READ_FAILED)).toBeInTheDocument();
            expect(screen.queryByText('Next →')).toBeNull();
            expect(screen.queryByText('Done ✓')).toBeNull();
            fireEvent.click(screen.getByText('Try again'));
            expect(await screen.findByText('Next →')).toBeInTheDocument();
            expect(api.updateMemberProfile).not.toHaveBeenCalled();
        },
    },
    {
        name: 'the wizard, another photo chosen: the photo alone, never the bio or contact',
        run: async () => {
            await openWizard();
            fireEvent.click(screen.getByText('Next →'));
            fireEvent.click(screen.getAllByRole('button', { name: /Select .* avatar/ })[0]);
            fireEvent.click(screen.getByText('Next →'));
            fireEvent.click(await screen.findByText('Done ✓'));
            await waitFor(() => expect(api.updateMemberProfile).toHaveBeenCalledTimes(1));
            const sent = vi.mocked(api.updateMemberProfile).mock.calls[0][1];
            expect(Object.keys(sent)).toEqual(['avatar']);
            expect(sent.avatar).toMatch(/^bundled:\/\//);
        },
    },
    // ── Notification switches and reminder ticks (S2) ──
    {
        name: 'notifications, the read fails: "Couldn\'t load" with Try again, no switches or ticks, nothing sent',
        run: async () => {
            vi.mocked(api.getNotificationPreferences).mockRejectedValueOnce(new Error('503'));
            await openNotifications();
            expect(screen.getByText(NOTIF_READ_FAILED)).toBeInTheDocument();
            expect(screen.queryByLabelText('Direct messages notifications')).toBeNull();
            expect(screen.queryByLabelText('1 day before')).toBeNull();
            fireEvent.click(screen.getByText('Try again'));
            expect(await screen.findByLabelText('Direct messages notifications')).toBeInTheDocument();
            expect(api.updateNotificationPreferences).not.toHaveBeenCalled();
        },
    },
    {
        name: 'notifications, Settings opened straight on them: read first, never the defaults unread',
        run: async () => {
            vi.mocked(api.getNotificationPreferences).mockResolvedValueOnce({ notify_chat: 'false' } as any);
            render(<SettingsPage identity={ME} initialMode="notifications" onIdentityUpdated={() => {}} onBack={() => {}} themePreference="system" onThemePreferenceChange={() => {}} />);
            await waitFor(() => expect(api.getNotificationPreferences).toHaveBeenCalledTimes(1));
            await waitFor(() => expect(chatSwitch()).toHaveAttribute('aria-checked', 'false'));
        },
    },
    {
        name: 'notifications, one switch: exactly its own key',
        run: async () => {
            await openNotifications();
            fireEvent.click(chatSwitch());
            await waitFor(() => expect(api.updateNotificationPreferences).toHaveBeenCalledTimes(1));
            expect(vi.mocked(api.updateNotificationPreferences).mock.calls[0][1]).toEqual({ notify_chat: false });
        },
    },
    {
        name: 'notifications, a switch whose save fails: back as it was, and "Not saved"',
        run: async () => {
            vi.mocked(api.updateNotificationPreferences).mockRejectedValueOnce(new TypeError('Failed to fetch'));
            await openNotifications();
            expect(chatSwitch()).toHaveAttribute('aria-checked', 'true');
            fireEvent.click(chatSwitch());
            const notSaved = await screen.findByTestId('notif-not-saved');
            expect(notSaved.textContent).toContain('Not saved');
            expect(notSaved.textContent).not.toContain('Failed to fetch');
            expect(chatSwitch()).toHaveAttribute('aria-checked', 'true');
        },
    },
    {
        name: 'notifications, a reminder tick whose save fails: back as it was, and "Not saved"',
        run: async () => {
            vi.mocked(api.updateNotificationPreferences).mockRejectedValueOnce(new Error('offline'));
            await openNotifications();
            expect(screen.getByLabelText('2 hours before')).not.toBeChecked();
            fireEvent.click(screen.getByLabelText('2 hours before'));
            await screen.findByTestId('notif-not-saved');
            expect(screen.getByLabelText('2 hours before')).not.toBeChecked();
            expect(screen.getByLabelText('1 day before')).toBeChecked();
        },
    },
];

describe('the web never saves back what it did not read', () => {
    for (const row of ROWS) it(row.name, row.run);
});

/**
 * The profile name on the web takes the node's length (core MEMBER_NAME_MAX, 32) and says as the member types whether the
 * name is free (sweep B20, P28: both web boxes took 20 where the node and the phone take 32, and the web learned a name was
 * taken only when the save failed). One table walks Edit profile and the profile wizard alike: the box's limit, a
 * 25-character name sent whole, a name over the limit refused in a plain line, and the community's answer under the box,
 * which holds back a save only where the node would refuse it.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfilePage } from './ProfilePage';
import { ProfileSetup } from '../components/ProfileSetup';
import * as api from '../lib/api';
import * as webJoin from '../lib/web-join';

vi.mock('../components/OnboardingGuide', () => ({ OnboardingGuide: () => null }));
vi.mock('../components/ArchetypeQuizModal', () => ({ ArchetypeQuizModal: () => null }));
vi.mock('../lib/visitor-lobby-gate', () => ({ communityInfoOnce: vi.fn(async () => ({ features: { beans: false } })) }));
vi.mock('../lib/identity', async () => ({
    ...(await vi.importActual('../lib/identity')),
    updateCallsign: vi.fn(async (callsign: string) => ({ ...ME, callsign })),
}));
vi.mock('../lib/api', async () => ({
    ...(await vi.importActual('../lib/api')),
    getMemberProfile: vi.fn(),
    updateMemberProfile: vi.fn(),
    registerMember: vi.fn(async () => null),
    nodeAddress: vi.fn(() => 'https://riverside.example.test'),
}));
// The community's answer about a name, asked as soon as the box rests (no wait in a test).
vi.mock('../lib/web-join', async () => ({
    ...(await vi.importActual('../lib/web-join')),
    checkCallsign: vi.fn(),
    NAME_CHECK_DEBOUNCE_MS: 0,
}));

const ME: any = { publicKey: 'me-pk', privateKey: 'priv', callsign: 'Rowan', createdAt: '2026-01-01T00:00:00.000Z' };
const HELD = { publicKey: ME.publicKey, callsign: 'Rowan', avatar: 'data:image/jpeg;base64,/9j/held', bio: '', contact: null, archetype: null };

const N25 = 'Alexandra Riverbank Smith';
const N32 = 'Alexandra Riverbank-Smithson Lee';
const N33 = `${N32}e`;
const TOO_LONG = 'Please keep your name to 32 characters.';
const FREE = '✓ Available on this community';
const TAKEN = 'That name is already taken on this community. Try another.';
const CHECKING = 'Checking availability…';

interface Screen {
    name: string;
    open: () => Promise<void>;
    box: () => HTMLInputElement;
    /** The button the name waits on: Save on Edit profile, Next on the wizard's name step. */
    go: () => HTMLButtonElement;
    /** From the name step to the save, and back to the sent update. */
    save: () => Promise<void>;
}

const SCREENS: Screen[] = [
    {
        name: 'Edit profile',
        open: async () => {
            render(<ProfilePage identity={ME} onBack={() => {}} />);
            await waitFor(() => expect(screen.queryByText('Loading profile...')).toBeNull());
        },
        box: () => screen.getByLabelText('Callsign ✏️') as HTMLInputElement,
        go: () => screen.getByText('Save Profile Changes').closest('button') as HTMLButtonElement,
        save: async () => {
            fireEvent.click(screen.getByText('Save Profile Changes'));
        },
    },
    {
        name: 'the profile wizard',
        open: async () => {
            render(<ProfileSetup identity={ME} onDone={() => {}} onIdentityUpdated={() => {}} />);
            await waitFor(() => expect(screen.queryByText('Loading profile...')).toBeNull());
            // It opens at the photo step for a member with a name and a photo: back to the name.
            if (!screen.queryByLabelText('Your name')) fireEvent.click(screen.getByText('← Back'));
        },
        box: () => screen.getByLabelText('Your name') as HTMLInputElement,
        go: () => screen.getByText('Next →').closest('button') as HTMLButtonElement,
        save: async () => {
            fireEvent.click(screen.getByText('Next →'));
            fireEvent.click(await screen.findByText('Next →'));
            fireEvent.click(await screen.findByText('Done ✓'));
        },
    },
];

/** The names a save sent. */
const namesSent = () => vi.mocked(api.updateMemberProfile).mock.calls.map(([, update]) => update.callsign).filter((c) => c !== undefined);

beforeEach(() => {
    vi.mocked(api.getMemberProfile).mockReset().mockResolvedValue(HELD as any);
    vi.mocked(api.updateMemberProfile).mockReset().mockImplementation(async (publicKey, update) => ({ success: true, profile: { ...HELD, publicKey, callsign: update.callsign ?? HELD.callsign } as any }));
    vi.mocked(webJoin.checkCallsign).mockReset().mockResolvedValue('available');
    vi.spyOn(window, 'alert').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe.each(SCREENS)('the profile name on $name (sweep B20)', (s) => {
    it('the box takes the node\'s 32 characters, not 20', async () => {
        await s.open();
        expect(s.box().maxLength).toBe(32);
    });

    it('a 25-character name: the community says it is free, and the save sends it whole', async () => {
        await s.open();
        fireEvent.change(s.box(), { target: { value: N25 } });
        expect(await screen.findByText(FREE)).toBeInTheDocument();
        expect(webJoin.checkCallsign).toHaveBeenCalledWith(N25, ME);
        expect(s.go()).not.toBeDisabled();
        await s.save();
        await waitFor(() => expect(namesSent()).toEqual([N25]));
    });

    it('a 32-character name is sent whole too', async () => {
        await s.open();
        fireEvent.change(s.box(), { target: { value: N32 } });
        expect(await screen.findByText(FREE)).toBeInTheDocument();
        await s.save();
        await waitFor(() => expect(namesSent()).toEqual([N32]));
    });

    it('a name over the limit is refused in a plain line, the community is not asked, and nothing is sent', async () => {
        await s.open();
        fireEvent.change(s.box(), { target: { value: N33 } });
        expect(await screen.findByText(TOO_LONG)).toBeInTheDocument();
        expect(s.go()).toBeDisabled();
        expect(webJoin.checkCallsign).not.toHaveBeenCalled();
        fireEvent.click(s.go());
        expect(api.updateMemberProfile).not.toHaveBeenCalled();
    });

    it('a name someone holds: said under the box, and the save waits', async () => {
        vi.mocked(webJoin.checkCallsign).mockResolvedValue('taken');
        await s.open();
        fireEvent.change(s.box(), { target: { value: 'Sam' } });
        expect(await screen.findByText(TAKEN)).toBeInTheDocument();
        expect(s.go()).toBeDisabled();
    });

    it('a check still out says so quietly and holds nothing back', async () => {
        vi.mocked(webJoin.checkCallsign).mockImplementation(() => new Promise(() => {}));
        await s.open();
        fireEvent.change(s.box(), { target: { value: 'Sam' } });
        expect(await screen.findByText(CHECKING)).toBeInTheDocument();
        expect(s.go()).not.toBeDisabled();
        await s.save();
        await waitFor(() => expect(namesSent()).toEqual(['Sam']));
    });

    it('a check that could not answer says nothing and holds nothing back', async () => {
        vi.mocked(webJoin.checkCallsign).mockResolvedValue('unknown');
        await s.open();
        fireEvent.change(s.box(), { target: { value: 'Sam' } });
        await waitFor(() => expect(webJoin.checkCallsign).toHaveBeenCalled());
        await waitFor(() => expect(screen.queryByText(CHECKING)).toBeNull());
        expect(screen.queryByTestId('name-line')).toBeNull();
        expect(s.go()).not.toBeDisabled();
    });

    // Review of #3460: the check said free, someone took the name before the save, and the node said 409. The "✓ Available"
    // said before stayed beside the node's "already taken", with Next and Save ready.
    const takenMeanwhile = async () => {
        let again: (a: 'available' | 'taken' | 'unknown') => void = () => {};
        vi.mocked(webJoin.checkCallsign).mockReset()
            .mockResolvedValueOnce('available')
            .mockImplementationOnce(() => new Promise((r) => { again = r; }));
        vi.mocked(api.updateMemberProfile).mockReset().mockRejectedValueOnce(Object.assign(new Error(TAKEN), { status: 409, code: 'callsign_taken' }));
        await s.open();
        fireEvent.change(s.box(), { target: { value: 'Sam' } });
        expect(await screen.findByText(FREE)).toBeInTheDocument();
        await s.save();
        await waitFor(() => expect(namesSent()).toEqual(['Sam']));
        await waitFor(() => expect(screen.getByTestId('name-line').textContent).toBe(TAKEN));
        expect(screen.queryByText(FREE), 'the answer from before the save').toBeNull();
        expect(screen.getAllByText(TAKEN), 'said once, under the box').toHaveLength(1);
        expect(s.go()).toBeDisabled();
        await waitFor(() => expect(webJoin.checkCallsign, 'asked again after the refusal').toHaveBeenCalledTimes(2));
        return (a: 'available' | 'taken' | 'unknown') => act(async () => { again(a); });
    };

    it('a name taken between the check and the save (409): the line says taken, not "✓ Available", and it waits', async () => {
        const answer = await takenMeanwhile();
        await answer('taken');
        expect(screen.getByTestId('name-line').textContent).toBe(TAKEN);
        expect(s.go()).toBeDisabled();
    });

    it('after that 409, a check that cannot answer leaves the node\'s word standing', async () => {
        const answer = await takenMeanwhile();
        await answer('unknown');
        expect(screen.getByTestId('name-line').textContent).toBe(TAKEN);
        expect(s.go()).toBeDisabled();
    });

    it('after that 409, only a check asked since can say the name is free again', async () => {
        const answer = await takenMeanwhile();
        await answer('available');
        expect(screen.getByTestId('name-line').textContent).toBe(FREE);
        expect(s.go()).not.toBeDisabled();
    });

    it('the name held, untouched: no line and no check', async () => {
        await s.open();
        expect(screen.queryByTestId('name-line')).toBeNull();
        expect(webJoin.checkCallsign).not.toHaveBeenCalled();
    });
});

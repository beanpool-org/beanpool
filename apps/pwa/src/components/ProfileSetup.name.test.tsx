/**
 * ProfileSetup's name goes to the node as a rename (/api/profile/update, as the phone's wizard sends it; sweep B20: it went
 * as a register, which keeps a join's 20 characters), and the node answers with the member's profile. This browser keeps
 * the name the node answers for this key, so it says what everyone else sees (#1231's confirmation, 4113964261). A name
 * someone took meanwhile is a 409: the wizard goes back to the name step in the community's words and keeps nothing.
 *
 * The stored identity is real (an in-memory IndexedDB); the node's routes are mocked at lib/api.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { ProfileSetup } from './ProfileSetup';
import * as api from '../lib/api';
import { generateIdentity, importIdentity, type BeanPoolIdentity } from '../lib/identity';
import { storedAccount } from '../lib/stored-account.test-support';
import { memoryIndexedDB } from '../lib/memory-indexeddb';
import { resolveAvatarUrl } from '../lib/avatar';

vi.mock('../lib/api', () => ({
    updateMemberProfile: vi.fn(async () => ({ success: true, profile: {} })),
    // A photo is there already, so the steps are the name, then on.
    getMemberProfile: vi.fn(async () => ({ avatar: 'data:image/jpeg;base64,AAAA', bio: '', contact: null })),
    registerMember: vi.fn(),
    nodeAddress: vi.fn(() => 'https://node.example.test'),
}));
// The page's shared read of /api/community/info: a community that asks for no photo before a post (Beans off). Where one is
// asked, the photo step waits for a pick instead (PR #3416 item 2; ProfileSetup.photoRule.test.tsx has that table).
vi.mock('../lib/visitor-lobby-gate', () => ({ communityInfoOnce: vi.fn(async () => ({ features: { beans: false } })) }));

let saved: BeanPoolIdentity;

beforeEach(async () => {
    vi.clearAllMocks();
    vi.stubGlobal('indexedDB', memoryIndexedDB());
    saved = await generateIdentity('Rowan');
    await importIdentity(saved);
});
afterEach(() => {
    vi.unstubAllGlobals();
});

/** The account as the app is handed it: that it has its 12 words, never the words. The browser's own copy keeps them. */
function handedOn() {
    const { mnemonic, ...account } = saved;
    expect(mnemonic).toHaveLength(12);
    return { ...account, hasWords: true };
}

/** The name `name`, then Next and Done. */
async function setName(name: string, onIdentityUpdated: (i: BeanPoolIdentity) => void) {
    render(<ProfileSetup identity={saved} onDone={vi.fn()} onIdentityUpdated={onIdentityUpdated} />);
    const field = await screen.findByLabelText('Your name');
    fireEvent.change(field, { target: { value: name } });
    fireEvent.click(screen.getByRole('button', { name: 'Next →' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Done ✓' }));
}

describe("ProfileSetup's name is the one the node keeps", () => {
    it('the name goes as a rename, alone: this browser keeps the name the node answers for this key, and the app is handed it', async () => {
        // The node keeps its own spelling of what it was sent (here it cut the outer spaces): the member goes by the node's.
        vi.mocked(api.updateMemberProfile).mockImplementation(async (publicKey) => ({ success: true, profile: { publicKey, callsign: 'Sam B' } as any }));
        const onIdentityUpdated = vi.fn();
        await setName('Sam', onIdentityUpdated);

        await waitFor(() => expect(onIdentityUpdated).toHaveBeenCalledTimes(1));
        expect(api.updateMemberProfile).toHaveBeenCalledTimes(1);
        expect(api.updateMemberProfile).toHaveBeenCalledWith(saved.publicKey, { callsign: 'Sam' });
        expect(api.registerMember).not.toHaveBeenCalled();
        expect(onIdentityUpdated.mock.calls[0][0]).toEqual({ ...handedOn(), callsign: 'Sam B' });
        expect(await storedAccount()).toEqual({ ...saved, callsign: 'Sam B' });
    });

    it('a name someone took meanwhile (409): back on the name step in the community\'s words, and this browser keeps its name', async () => {
        const taken = Object.assign(new Error('That name is already taken on this community. Try another.'), { status: 409 });
        vi.mocked(api.updateMemberProfile).mockRejectedValue(taken);
        const onIdentityUpdated = vi.fn();
        await setName('Sam', onIdentityUpdated);

        expect(await screen.findByText('That name is already taken on this community. Try another.')).toBeInTheDocument();
        expect(screen.getByLabelText('Your name')).toBeInTheDocument();
        expect(onIdentityUpdated).not.toHaveBeenCalled();
        expect(await storedAccount()).toEqual(saved);
    });

    it('an answer about another key changes nothing: this browser keeps the name it sent', async () => {
        vi.mocked(api.updateMemberProfile).mockResolvedValue({ success: true, profile: { publicKey: 'a-neighbour', callsign: 'Sam' } as any });
        const onIdentityUpdated = vi.fn();
        await setName('Sam', onIdentityUpdated);

        await waitFor(() => expect(onIdentityUpdated).toHaveBeenCalledTimes(1));
        expect(onIdentityUpdated.mock.calls[0][0]).toEqual({ ...handedOn(), callsign: 'Sam' });
        expect(await storedAccount()).toEqual({ ...saved, callsign: 'Sam' });
    });

    it('Done is NOT disabled on the avatar step when no picture is picked (§4.5 non-blocking)', async () => {
        vi.mocked(api.getMemberProfile).mockResolvedValue({ avatar: null, bio: '', contact: null } as any);
        render(<ProfileSetup identity={saved} onDone={vi.fn()} onIdentityUpdated={vi.fn()} />);

        // Directly opens at avatar step because callsign is already set in saved identity
        expect(await screen.findByText('📸 Choose your look')).toBeInTheDocument();
        const doneBtn = screen.getByRole('button', { name: 'Done ✓' });
        // Standing rule: sign-up photo is non-blocking, Done must not be disabled
        expect(doneBtn).not.toBeDisabled();
    });

    it('with no picture picked, the preview is the ready-made picture the key picks, never the first letter (Pictures S4)', async () => {
        vi.mocked(api.getMemberProfile).mockResolvedValue({ avatar: null, bio: '', contact: null } as any);
        const { container } = render(<ProfileSetup identity={saved} onDone={vi.fn()} onIdentityUpdated={vi.fn()} />);
        expect(await screen.findByText('📸 Choose your look')).toBeInTheDocument();
        expect(screen.queryByText('R')).toBeNull();
        const preview = container.querySelector('.w-24.h-24') as HTMLElement;
        expect(preview.style.background).toContain(resolveAvatarUrl(null, saved.publicKey)!);
    });
});

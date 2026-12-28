import { afterEach, describe, expect, it, vi } from 'vitest';
import * as api from './api';
import { noAnswerError } from './no-answer';
import { getProfileStatus } from './profile-status';

// Walk of 28 Dec 2026, row 3: with the network cut, Accept said "Finish your profile first … you need a photo" to a member
// who has one. A photo that couldn't be looked up is not a missing photo.
const me = (callsign: string) => ({ publicKey: 'me', privateKey: 'k', callsign, createdAt: '2026-09-17T00:00:00.000Z' });
const PHOTO = 'data:image/png;base64,AAAA';

describe('getProfileStatus: what is known to be missing, and what could not be read', () => {
    afterEach(() => vi.restoreAllMocks());
    it.each([
        // callsign, the profile read, → complete, missingName, missingAvatar, notRead
        ['Mia', 'photo', true, false, false, undefined],
        ['Mia', 'none', false, false, true, undefined],
        ['Mia', 'cut', false, false, false, true],
        ['M', 'photo', false, true, false, undefined],
        ['M', 'none', false, true, true, undefined],
        ['M', 'cut', false, true, false, undefined],
    ] as const)('%s, %s', async (callsign, read, complete, missingName, missingAvatar, notRead) => {
        const asked = vi.spyOn(api, 'getMemberProfile');
        if (read === 'cut') asked.mockRejectedValue(noAnswerError());
        else asked.mockResolvedValue({ avatar: read === 'photo' ? PHOTO : null } as never);
        const status = await getProfileStatus(me(callsign));
        expect([status.complete, status.missingName, status.missingAvatar, status.notRead]).toEqual([complete, missingName, missingAvatar, notRead]);
    });
});

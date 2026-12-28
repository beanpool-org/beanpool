import { describe, expect, it } from 'vitest';
import { audienceOfGroup, audienceSent, EVERYONE, groupsToPostTo, hostFits, keptAudience, mustAskAudience, sameAudience } from './post-audience.js';
import { postButton } from './post-button.js';

const CREW = { id: 'g1', name: 'Garden Crew', viewerRole: 'member', viewerStatus: 'active' } as const;

describe('who a post is for', () => {
    it('is Everyone only when it says so: anything else read back is a group, named or not', () => {
        expect(keptAudience({ scope: 'public', groupId: '' })).toEqual(EVERYONE);
        expect(keptAudience({ scope: 'public', groupId: 'g1' })).toEqual(EVERYONE);
        expect(keptAudience({ scope: 'group', groupId: 'g1' })).toEqual({ scope: 'group', groupId: 'g1' });
        for (const v of [undefined, null, '', 'public', 7, [], {}, { scope: 'everyone' }, { scope: 'group' }, { scope: 'group', groupId: 7 }, { groupId: 'g1' }]) {
            expect(keptAudience(v), JSON.stringify(v)).toEqual({ scope: 'group', groupId: '' });
            expect(mustAskAudience(keptAudience(v), [CREW]), JSON.stringify(v)).toBe(true);
        }
    });

    it('offers the groups the node takes this member\'s post for, and no other', () => {
        const rows = (['convenor', 'member', 'observer', null, undefined] as const).flatMap((viewerRole) =>
            (['active', 'pending_approval', 'invited', 'removed', null, undefined] as const).flatMap((viewerStatus) =>
                [null, undefined, '2026-12-01T00:00:00Z'].map((closedAt) => ({ id: `${viewerRole} ${viewerStatus} ${closedAt}`, viewerRole, viewerStatus, closedAt }))));
        expect(groupsToPostTo(rows).map((g) => g.id)).toEqual(['convenor active null', 'convenor active undefined', 'member active null', 'member active undefined']);
    });

    it('asks for a group that is not one of them, and never for Everyone', () => {
        expect(mustAskAudience(EVERYONE, [])).toBe(false);
        expect(mustAskAudience(audienceOfGroup('g1'), [CREW])).toBe(false);
        expect(mustAskAudience(audienceOfGroup('g1'), [])).toBe(true);
        expect(mustAskAudience(audienceOfGroup('g2'), [CREW])).toBe(true);
    });

    it('is sent as it stands: Everyone names no group, and a group is never Everyone', () => {
        expect(audienceSent(EVERYONE)).toEqual({ audienceScope: 'public' });
        expect(audienceSent(audienceOfGroup('g1'))).toEqual({ audienceScope: 'group', targetGroupId: 'g1' });
        expect(audienceSent(audienceOfGroup('')).audienceScope).toBe('group');
    });

    it('is the same only for the same group', () => {
        expect(sameAudience(EVERYONE, { scope: 'public', groupId: 'left over' })).toBe(true);
        expect(sameAudience(audienceOfGroup('g1'), audienceOfGroup('g1'))).toBe(true);
        expect(sameAudience(audienceOfGroup('g1'), audienceOfGroup('g2'))).toBe(false);
        expect(sameAudience(EVERYONE, audienceOfGroup(''))).toBe(false);
    });

    // The rule an event's host follows on both apps: a host that can't host for the audience is let go, and never moves the audience.
    it.each([
        ['me', [true, true, true]], ['ent:e1', [true, false, false]], ['group:g1', [false, true, false]], ['group:', [false, false, false]],
    ] as const)('%s can host for Everyone, g1 and g2: %j', (host, can) => {
        expect([EVERYONE, audienceOfGroup('g1'), audienceOfGroup('g2')].map((who) => hostFits(host, who))).toEqual(can);
    });

    it('is named on the button once nothing is missing', () => {
        const ready = { title: 'Lemons', category: 'food', description: 'From my tree', photoMissing: false, hasLocation: true, priceMissing: false, posting: false };
        const says = (over: object) => postButton({ type: 'offer', ...ready, ...over }).label;
        expect(says({})).toBe('Post Offer');
        expect(says({ groupName: null })).toBe('Post Offer');
        expect(says({ groupName: 'Garden Crew' })).toBe('Post Offer to Garden Crew');
        expect(says({ type: 'need', groupName: 'Garden Crew' })).toBe('Post Need to Garden Crew');
        expect(says({ groupName: 'Garden Crew', title: '' })).toBe('Add a title');
        expect(says({ groupName: 'Garden Crew', posting: true })).toBe('Posting...');
    });
});

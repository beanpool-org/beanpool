/**
 * One way to post. The Market tab's + and the map's + render the same `NEW_POST_TYPES` through the same
 * NewPostTypeSheet, so holding this list to all four types holds BOTH compose entries to them — the map's
 * + used to open an Offer/Need-only sheet, and that is the regression these tests exist to catch.
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
    KNOWLEDGE_COMPOSE_OPTION,
    NEW_POST_TYPES,
    TOOL_DRAFT_FRESH_MS,
    composeOptions,
    clearDraftToolMarker,
    composeCarriesPin,
    composeOptionA11yLabel,
    composeTargetFor,
    decideDraftOpen,
    isRestorableDraft,
    isToolDraft,
    parseNewPostParam,
    type ComposePostType,
} from '../compose-options';

describe('the compose chooser', () => {
    it('offers all four post types, in order', () => {
        expect(NEW_POST_TYPES.map(o => o.id)).toEqual(['offer', 'need', 'poll', 'event']);
    });

    it('says plainly what each kind is: an Offer is what you give or do, a Need is what you look for (Marty, 9 Nov)', () => {
        expect(NEW_POST_TYPES.map(o => o.title)).toEqual(['Offer', 'Need', 'Community Poll', 'Event']);
        expect(NEW_POST_TYPES.map(o => o.description)).toEqual([
            "Something you'll give or do for others",
            "Something you're looking for",
            'Ask a question with 2–4 options in the feed',
            'A gathering with a time and a place',
        ]);
    });

    it('gives every row an emoji and a screen-reader label', () => {
        for (const option of NEW_POST_TYPES) {
            expect(option.emoji).not.toBe('');
            expect(composeOptionA11yLabel(option)).toBe(`${option.title}: ${option.description}`);
        }
    });

    it('lists each type exactly once', () => {
        expect(new Set(NEW_POST_TYPES.map(o => o.id)).size).toBe(NEW_POST_TYPES.length);
    });
});

describe('the fifth row: Local knowledge (slice K4)', () => {
    it("is offered after the four only where Learn is live, in the design's words", () => {
        expect(composeOptions({ learn: true }).map(o => o.id)).toEqual(['offer', 'need', 'poll', 'event', 'knowledge']);
        expect(composeOptions({ learn: false }).map(o => o.id)).toEqual(['offer', 'need', 'poll', 'event']);
        expect(KNOWLEDGE_COMPOSE_OPTION).toEqual({ id: 'knowledge', emoji: '📖', title: 'Local knowledge', description: 'Something worth knowing about this place' });
        expect(composeOptionA11yLabel(KNOWLEDGE_COMPOSE_OPTION)).toBe('Local knowledge: Something worth knowing about this place');
    });

    it("opens Learn's form, a screen of its own, and never carries a map pin", () => {
        expect(composeTargetFor('knowledge')).toBe('knowledge-screen');
        expect(composeCarriesPin('knowledge')).toBe(false);
    });

    it('the one New Post screen opens that screen for it, and Home and the Market open that screen, so no choice is dropped', () => {
        const root = path.resolve(__dirname, '../..');
        const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
        expect(read('app/new-listing.tsx')).toMatch(/'knowledge-screen'\) \{ router\.(push|replace)\('\/learn\/new'\)/);
        for (const rel of ['app/(tabs)/index.tsx', 'app/(tabs)/market.tsx']) {
            expect(read(rel), rel).toContain("router.push({ pathname: '/new-listing', params: { newPost: 'true' } })");
        }
    });
});

describe('which form a choice opens', () => {
    it('sends Offer and Need to the map sheet, and Poll and Event to their own modals', () => {
        expect(composeTargetFor('offer')).toBe('offer-need-form');
        expect(composeTargetFor('need')).toBe('offer-need-form');
        expect(composeTargetFor('poll')).toBe('poll-modal');
        expect(composeTargetFor('event')).toBe('event-modal');
    });

    it('has a form for every type it offers', () => {
        for (const option of NEW_POST_TYPES) {
            expect(composeTargetFor(option.id)).toBeTruthy();
        }
    });
});

describe('carrying an already-dropped pin', () => {
    it('carries into Offer, Need and Event', () => {
        expect(composeCarriesPin('offer')).toBe(true);
        expect(composeCarriesPin('need')).toBe(true);
        expect(composeCarriesPin('event')).toBe(true);
    });

    // The maintainer's call, 2026-09-18: a poll stays in the list and is still offered on the map.
    it('never carries into a Poll, which has no pin', () => {
        expect(composeCarriesPin('poll')).toBe(false);
    });
});

describe('the ?newPost= deep link', () => {
    it('still opens the chooser for newPost=true', () => {
        expect(parseNewPostParam('true')).toBe('chooser');
    });

    it('opens a named type straight into its form, so the Market tab does not bounce into a second chooser', () => {
        for (const option of NEW_POST_TYPES) {
            expect(parseNewPostParam(option.id)).toBe(option.id);
        }
    });

    it('does nothing for a blank, cleared or unknown value', () => {
        expect(parseNewPostParam('')).toBeNull();
        expect(parseNewPostParam(undefined)).toBeNull();
        expect(parseNewPostParam(null)).toBeNull();
        expect(parseNewPostParam('false')).toBeNull();
        expect(parseNewPostParam('offers')).toBeNull();
        expect(parseNewPostParam('OFFER')).toBeNull();
    });
});

describe('the whole compose entry, end to end', () => {
    // What the map's + does: chooser → a type → a form. Every type has to land somewhere real.
    it('routes every offered type to a form, and only Poll arrives without a pin', () => {
        const landed = NEW_POST_TYPES.map(o => ({
            id: o.id as ComposePostType,
            target: composeTargetFor(o.id),
            pin: composeCarriesPin(o.id),
        }));
        expect(landed).toEqual([
            { id: 'offer', target: 'offer-need-form', pin: true },
            { id: 'need', target: 'offer-need-form', pin: true },
            { id: 'poll', target: 'poll-modal', pin: false },
            { id: 'event', target: 'event-modal', pin: true },
        ]);
    });
});

describe('saved draft decisions for openComposer (tool-draft-composer)', () => {
    const ANCHOR = 'https://mullum.example';

    const toolDraft = {
        anchorUrl: ANCHOR,
        postType: 'offer',
        postCategory: 'tools',
        postTags: [],
        postFreeTags: [],
        postTitle: 'Lawnmower for loan',
        postDescription: 'Available all weekend, sharp blade.',
        postCredits: '5',
        postPriceType: 'daily',
        postItemCount: '',
        postItemLot: '',
        postRepeatable: false,
        postCashAlsoNeeded: false,
        postPhotos: ['data:image/jpeg;base64,abc'],
        postLat: null,
        postLng: null,
        postReach: 'local',
        postReachPeers: [],
        postAudience: { scope: 'public', groupId: '' },
        savedAt: 123456789,
        source: 'tool',
        tool: 'lawn-care',
    };

    const memberDraft = {
        anchorUrl: ANCHOR,
        postType: 'need',
        postCategory: 'gardening',
        postTags: [],
        postFreeTags: [],
        postTitle: 'Seeking wheelbarrow',
        postDescription: 'For mulch this Saturday',
        postCredits: '',
        postPriceType: 'fixed',
        postItemCount: '',
        postItemLot: '',
        postRepeatable: false,
        postCashAlsoNeeded: false,
        postPhotos: [],
        postLat: null,
        postLng: null,
        postReach: 'local',
        postReachPeers: [],
        savedAt: 123456789,
    };

    /**
     * The composer's own restoreDraft (app/new-listing.tsx, map.tsx's until MAP-FORM; read from the file, never edited),
     * run on a draft as it comes back from storage, with its setters recording what the composer is given.
     */
    function restoredByMap(stored: string): Record<string, unknown> {
        const map = fs.readFileSync(path.join(__dirname, '../../app/new-listing.tsx'), 'utf8');
        const start = map.indexOf('const restoreDraft = (d: any) => {');
        expect(start).toBeGreaterThan(-1);
        const source = map.slice(start, map.indexOf('\n    };', start) + '\n    };'.length).replace('(d: any)', '(d)').replace(/^const restoreDraft = /, '');
        const setters = [...new Set(source.match(/\bset[A-Z]\w*/g) ?? [])];
        const state: Record<string, unknown> = {};
        const restore = new Function(...setters, `return ${source.replace(/;\s*$/, '')}`)(...setters.map((s) => (v: unknown) => { state[s.slice(3)] = v; }));
        restore(JSON.parse(stored));
        return state;
    }

    it('a tool draft opens with no question, and the composer is given its prefill', () => {
        expect(isToolDraft(toolDraft)).toBe(true);
        // As openComposer reads it: from storage, just after the door wrote it.
        const stored = JSON.stringify(toolDraft);
        expect(decideDraftOpen(JSON.parse(stored), ANCHOR, toolDraft.savedAt + 2_000)).toBe('open-tool');
        expect(restoredByMap(stored)).toEqual({
            PostType: 'offer', PostCategory: 'tools', PostTags: [], PostFreeTags: [], PostTitle: 'Lawnmower for loan', PostDescription: 'Available all weekend, sharp blade.',
            // The unit the draft names goes to the composer's PICKED unit (the one in force is derived from it, and is Total again
            // where the node does not take Each); the count and the price for all of them go with it, empty for a door's draft.
            PostCredits: '5', PickedPriceType: 'daily', PostItemCount: '', PostItemLot: '', PostRepeatable: false, PostCashAlsoNeeded: false, PostPhotos: ['data:image/jpeg;base64,abc'],
            PostLat: null, PostLng: null, PinSource: null, PostReach: 'local', PostReachPeers: [], PostAudience: { scope: 'public', groupId: '' },
            // The photo box's helping line (D5, DESIGN-credit-unlock-offer-fable.md §2.6): only an idea's draft carries one.
            PhotoHint: '',
        });
    });

    it("a tool draft its door didn't open (the open stopped at the profile check) asks on a later +, as any unfinished post", () => {
        // The door writes the draft immediately before it opens the composer's route: the composer reads it within seconds.
        expect(decideDraftOpen(toolDraft, ANCHOR, toolDraft.savedAt)).toBe('open-tool');
        expect(decideDraftOpen(toolDraft, ANCHOR, toolDraft.savedAt + TOOL_DRAFT_FRESH_MS)).toBe('open-tool');
        // Later: the member went to set up their profile and came back to the +, or tapped it the next day.
        expect(decideDraftOpen(toolDraft, ANCHOR, toolDraft.savedAt + TOOL_DRAFT_FRESH_MS + 1)).toBe('ask-unfinished');
        expect(decideDraftOpen(toolDraft, ANCHOR, toolDraft.savedAt + 86_400_000)).toBe('ask-unfinished');
        // A time that isn't one, or one ahead of this phone's clock (the clock moved back): asked, never opened unasked.
        expect(decideDraftOpen({ ...toolDraft, savedAt: undefined }, ANCHOR, toolDraft.savedAt)).toBe('ask-unfinished');
        expect(decideDraftOpen({ ...toolDraft, savedAt: 'soon' }, ANCHOR, toolDraft.savedAt)).toBe('ask-unfinished');
        expect(decideDraftOpen(toolDraft, ANCHOR, toolDraft.savedAt - 1)).toBe('ask-unfinished');
        // Within two minutes, as the window is said to be.
        expect(TOOL_DRAFT_FRESH_MS).toBeLessThanOrEqual(120_000);
    });

    it('a member’s own unfinished draft still asks', () => {
        expect(isToolDraft(memberDraft)).toBe(false);

        // openComposer decision: ask the member whether to continue or start fresh
        const decision = decideDraftOpen(memberDraft, ANCHOR);
        expect(decision).toBe('ask-unfinished');
    });

    it('a tool draft that the member edited and left asks next time (marker cleared)', () => {
        // When openComposer opens the tool draft, it strips the tool marker from storage
        const cleared = clearDraftToolMarker(toolDraft);
        expect(cleared.source).toBeUndefined();
        expect(cleared.tool).toBeUndefined();
        expect(isToolDraft(cleared)).toBe(false);

        // Prefilled content was preserved when stripping marker
        expect(cleared.postTitle).toBe('Lawnmower for loan');
        expect(cleared.postDescription).toBe('Available all weekend, sharp blade.');

        // Reopening that cleared draft asks as a member unfinished post
        expect(decideDraftOpen(cleared, ANCHOR)).toBe('ask-unfinished');

        // Similarly, if member edited the title and persistDraft auto-saved (which doesn't include source)
        const memberEditedDraft = {
            ...cleared,
            postTitle: 'Lawnmower for loan (with petrol)',
        };
        expect(decideDraftOpen(memberEditedDraft, ANCHOR)).toBe('ask-unfinished');
    });

    it('starts fresh if draft is for a different community, has no content, or is missing', () => {
        expect(decideDraftOpen(null, ANCHOR)).toBe('start-fresh');
        expect(decideDraftOpen(undefined, ANCHOR)).toBe('start-fresh');

        // Mismatched community anchorUrl
        expect(decideDraftOpen(toolDraft, 'https://other-community.example')).toBe('start-fresh');
        expect(decideDraftOpen(memberDraft, 'https://other-community.example')).toBe('start-fresh');

        // Empty draft content
        const emptyDraft = { anchorUrl: ANCHOR, postTitle: '', postDescription: '', postPhotos: [] };
        expect(decideDraftOpen(emptyDraft, ANCHOR)).toBe('start-fresh');
        expect(isRestorableDraft(emptyDraft, ANCHOR)).toBe(false);
    });

    it('isToolDraft strictly requires source: "tool" and a non-empty tool id', () => {
        expect(isToolDraft({ source: 'tool', tool: 'my-tool' })).toBe(true);
        expect(isToolDraft({ source: 'other', tool: 'my-tool' })).toBe(false);
        expect(isToolDraft({ source: 'tool', tool: '' })).toBe(false);
        expect(isToolDraft({ source: 'tool' })).toBe(false);
        expect(isToolDraft({})).toBe(false);
        expect(isToolDraft(null)).toBe(false);
        expect(isToolDraft('tool')).toBe(false);
    });
});

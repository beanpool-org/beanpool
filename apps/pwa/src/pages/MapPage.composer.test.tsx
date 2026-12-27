/**
 * The Map's New Post, as tables (review of #3536):
 * - SENDS: a post that landed is never offered back, whichever way the member left, and the same words never go twice while
 *   one is still out (lib/composer-sends.ts). Every kind x way of leaving x answer x words.
 * - TOLD OR KEPT: a post, or an event's edit, that failed is told to the member or its words are kept, never neither. Every
 *   kind, and an edit, x way of leaving x answer, and the ways its words can go afterwards.
 * - PINS: one way into the pin step. Every way in x Cancel or Confirm x the pins there were before; and a late answer from My
 *   location after each thing that can happen to the pin first.
 * - PRESSES: a live button whose press is refused goes to the first field that is wrong.
 * - QUESTIONS and SHEETS: a door's question answered on the chooser shows the form; a form emptied closes what was open over it.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { MapPage } from './MapPage';
import type { BeanPoolIdentity } from '../lib/identity';
import * as api from '../lib/api';
import { resetCommunityInfoOnce } from '../lib/visitor-lobby-gate';
import { readComposerPost } from '../lib/composer-draft';
import { linkForumThing } from '../lib/forum';
import { LOST_ANSWER_WORDS } from '@beanpool/core';

vi.mock('leaflet.markercluster', () => ({}));
/** A map that keeps its listeners, so a tap and a location answer reach them as Leaflet's would. */
const maps = vi.hoisted(() => [] as Array<{ fire: (name: string, e?: unknown) => void }>);
vi.mock('leaflet', () => {
    const group = () => ({ clearLayers: vi.fn(), addLayer: vi.fn(), addTo: vi.fn().mockReturnThis(), on: vi.fn(), getVisibleParent: vi.fn() });
    const shape = () => ({ addTo: vi.fn().mockReturnThis(), setLatLng: vi.fn(), setRadius: vi.fn(), remove: vi.fn(), on: vi.fn(), getBounds: vi.fn() });
    return {
        default: {
            map: vi.fn(() => {
                const on = new Map<string, Set<(e: unknown) => void>>();
                const map = {
                    on: (name: string, fn: (e: unknown) => void) => { on.set(name, (on.get(name) ?? new Set()).add(fn)); },
                    off: (name: string, fn: (e: unknown) => void) => { on.get(name)?.delete(fn); },
                    fire: (name: string, e?: unknown) => [...(on.get(name) ?? [])].forEach(fn => fn(e)),
                    locate: vi.fn(), setView: vi.fn(), panBy: vi.fn(), fitBounds: vi.fn(), remove: vi.fn(), removeLayer: vi.fn(),
                    getBoundsZoom: () => 18, getZoom: () => 13, getCenter: () => ({ lat: 0, lng: 0 }), getSize: () => ({ x: 320, y: 640 }),
                    getContainer: () => ({ getBoundingClientRect: () => ({ top: 0, bottom: 640, left: 0, right: 320 }), appendChild: () => {} }),
                    latLngToContainerPoint: () => ({ x: 160, y: 300 }),
                };
                maps.push(map);
                return map;
            }),
            tileLayer: () => ({ addTo: vi.fn() }),
            control: { attribution: () => ({ addAttribution: vi.fn().mockReturnThis(), addTo: vi.fn() }) },
            divIcon: (o: unknown) => o, point: (x: number, y: number) => ({ x, y }),
            marker: shape, circle: shape, markerClusterGroup: group, layerGroup: group,
        },
    };
});
vi.mock('../lib/forum', async (orig) => ({ ...(await orig<Record<string, unknown>>()), linkForumThing: vi.fn(async () => ({})) }));
vi.mock('../lib/geo', () => ({ haversineDistance: vi.fn(() => 0), loadRadiusSettings: vi.fn(() => null) }));
vi.mock('../lib/profile-status', () => ({ getProfileStatus: vi.fn(async () => ({ complete: true })), describeMissing: vi.fn(() => '') }));
// A photo, without the file and the canvas: they have their own tests.
vi.mock('../components/PostPhotoPicker', async (orig) => ({ ...(await orig<Record<string, unknown>>()), pickedPostPhotos: vi.fn(async () => ({ photos: ['data:image/jpeg;base64,AAAA'], leftOut: 0 })) }));

const ME: BeanPoolIdentity = { publicKey: 'a'.repeat(64), privateKey: 'k', callsign: 'Wren', createdAt: '2026-09-17T00:00:00.000Z' };
type Kind = 'offer' | 'need' | 'poll' | 'event';
/** What the app says of each that failed, to a member who has left its form; the node's reason goes under it. */
const FAILED: Record<Kind, string> = { offer: 'Failed to create post. Are you offline?', need: 'Failed to create post. Are you offline?', poll: 'Failed to create poll.', event: 'Failed to create the event.' };
const REASON = 'Muted until Friday';
const KIND_BUTTON: Record<Kind, string> = { offer: '🟢 Offer', need: '🟠 Need', poll: '🗳️ Poll', event: 'Event' };
const POST_BUTTON: Record<Kind, string> = { offer: 'Post Offer', need: 'Post Need', poll: '🗳️ Create Poll', event: 'Create Event' };
const TITLE_BOX: Record<Kind, string> = { offer: 'What do you need/offer?', need: 'What do you need/offer?', poll: 'What should our community decide?', event: 'Working bee at the hall' };

beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    maps.length = 0;
    resetCommunityInfoOnce();
    vi.spyOn(api, 'getCommunityInfo').mockResolvedValue({ profile: 'local', features: { beans: true, onlineEvents: true, perItem: true } } as any);
    vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([]);
    vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
    vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
    vi.spyOn(api, 'getGroups').mockResolvedValue([]);
    vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
    vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
    vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
    vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
    vi.spyOn(api, 'getEventZone').mockResolvedValue(null as any);
    window.alert = vi.fn();
    Element.prototype.scrollIntoView = vi.fn();
});
/** Every send still out is answered as a test ends: what is on its way outlives the page (lib/composer-sends.ts). */
const unanswered = new Set<(e: Error) => void>();
afterEach(async () => {
    cleanup();
    unanswered.forEach(lose => lose(new TypeError('Failed to fetch')));
    unanswered.clear();
    await Promise.resolve();
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
});

const press = async (el: HTMLElement) => { await act(async () => { fireEvent.click(el); }); };
const form = () => screen.getByTestId('map-new-post-panel');
const box = (placeholder: string) => within(form()).queryByPlaceholderText(placeholder) as HTMLInputElement | null;
/** Typed as a member can: a box inside `inert` takes nothing. */
const type = (el: HTMLElement, value: string) => { if (!el.closest('[inert]')) fireEvent.change(el, { target: { value } }); };
const submit = () => within(form()).queryByTestId('new-post-submit') as HTMLButtonElement | null;
const tapMap = async (lat: number, lng: number) => { await act(async () => { maps.at(-1)!.fire('click', { latlng: { lat, lng } }); }); };
const step = () => screen.queryByTestId('new-post-pin-step');
const inStep = async (name: 'Cancel' | 'Confirm') => press(within(step()!).getByRole('button', { name }));
async function dropPin(lat = -28.55, lng = 153.5) {
    await press(within(form()).getByRole('button', { name: /Drop a pin/ }));
    await tapMap(lat, lng);
    await inStep('Confirm');
}
async function plus() { await press(await screen.findByRole('button', { name: 'New Post' })); await screen.findByTestId('map-new-post-panel'); }
async function pick(kind: Kind) {
    if (!submit()) await press(within(form()).getByRole('button', { name: KIND_BUTTON[kind] }));
}
/** Everything a post of this kind needs that the form doesn't hold yet, under `title`. */
async function fill(kind: Kind, title: string) {
    await pick(kind);
    if (box(TITLE_BOX[kind])!.value !== title) type(box(TITLE_BOX[kind])!, title);
    if (kind === 'poll') {
        const [a, b] = within(form()).getAllByPlaceholderText(/^Option/);
        type(a, 'Saturday'); type(b, 'Sunday');
        return;
    }
    if (kind === 'event') type(form().querySelector<HTMLElement>('#event-start')!, '2090-01-01T10:00');
    else {
        type(box('Describe what you need/offer...')!, 'From my tree');
        type(box('Beans')!, '2');
        if (within(form()).getByTestId('new-post-category').dataset.value === '') {
            await press(within(form()).getByTestId('new-post-category'));
            await press(screen.getByTestId('new-post-category-sheet').querySelector<HTMLElement>('[data-category="food"]')!);
        }
    }
    if (!within(form()).queryByAltText('photo 1')) {
        await act(async () => { fireEvent.change(form().querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'p.jpg', { type: 'image/jpeg' })] } }); });
        await press(screen.getByRole('button', { name: 'Done' }));
    }
    if (!within(form()).queryByText('✓ Location set')) await dropPin();
}

/** Sends that answer when the test says: `sends[i].answer`, with the title each carried. */
function heldSends() {
    const sends: Array<{ title: string; answer: (how: Answer) => Promise<void> }> = [];
    vi.spyOn(api, 'createMarketplacePost').mockImplementation((post) => new Promise((resolve, reject) => {
        unanswered.add(reject);
        sends.push({
            title: post.title,
            answer: async (how) => {
                await act(async () => { answerWith(how, () => resolve({ success: true, post: { id: `p${sends.length}` } } as any), reject); });
            },
        });
    }));
    return sends;
}
type Answer = 'landed' | 'refused' | 'lost';
const toldOf = (kind: Kind, answer: Answer) => (answer === 'refused' ? `${FAILED[kind]}\n\n${REASON}` : FAILED[kind]);
const answerWith = (how: Answer, resolve: () => void, reject: (e: Error) => void) => {
    if (how === 'landed') resolve();
    else reject(how === 'refused' ? Object.assign(new Error(REASON), { status: 403, code: 'moderation_muted' }) : new TypeError('Failed to fetch'));
};

const KINDS: Kind[] = ['offer', 'need', 'poll', 'event'];
const WAYS = ['stayed', '✕ and + again', "another tab's door"] as const;
const ANSWERS: Answer[] = ['landed', 'refused', 'lost'];
const WORDS = ['same', 'changed'] as const;
const SENDS = KINDS.flatMap(kind => WAYS.flatMap(way => ANSWERS.flatMap(answer => WORDS.map(words => ({ kind, way, answer, words })))));

describe('SENDS: what the form holds after a send, and what a second press sends', () => {
    it.each(SENDS)('$kind, $way, $answer, $words words', async ({ kind, way, answer, words }) => {
        const sends = heldSends();
        const onNavigate = vi.fn();
        const door = { identity: ME, onNavigate, openNewPost: true, initialPostType: kind };
        let page!: ReturnType<typeof render>;
        await act(async () => { page = render(way === "another tab's door" ? <MapPage {...door} /> : <MapPage identity={ME} onNavigate={onNavigate} />); });
        if (way !== "another tab's door") await plus();
        await fill(kind, 'Lemons');
        await press(within(form()).getByRole('button', { name: POST_BUTTON[kind] }));
        expect(sends.map(s => s.title)).toEqual(['Lemons']);

        // Before the answer: left or not, and the words changed or not. Then a press.
        if (way === 'stayed') {
            if (words === 'changed') type(box(TITLE_BOX[kind])!, 'Limes');
            expect(box(TITLE_BOX[kind])!.value, 'what is being sent holds still').toBe('Lemons');
            expect(submit()).toBeDisabled();
        } else {
            await press(within(form()).getByRole('button', { name: 'Close new post' }));
            if (way === '✕ and + again') await plus();
            else {
                page.unmount();
                await act(async () => { page = render(<MapPage {...door} />); });
            }
            await pick(kind);
            // A poll and an event are never kept past the page: there, the member writes the words again.
            if (box(TITLE_BOX[kind])!.value === '') await fill(kind, 'Lemons');
            expect(box(TITLE_BOX[kind])!.value).toBe('Lemons');
            expect(submit(), 'the same words, still out').toHaveTextContent('Still sending…');
            await press(submit()!);
            expect(sends).toHaveLength(1);
            if (words === 'changed') {
                type(box(TITLE_BOX[kind])!, 'Limes');
                expect(submit(), 'new words are not on their way').not.toHaveTextContent('Still sending…');
            }
        }

        onNavigate.mockClear();
        await sends[0].answer(answer);
        if (way !== 'stayed') {
            expect(onNavigate, 'left: nothing opens').not.toHaveBeenCalled();
            // Silent only where the words sent are kept: in this browser (an Offer, a Need), or by the page they were sent from.
            const kept = words === 'same' && (way === '✕ and + again' || kind === 'offer' || kind === 'need');
            if (answer === 'landed' || kept) expect(window.alert, 'landed, or kept: nothing is said').not.toHaveBeenCalled();
            else expect(vi.mocked(window.alert).mock.calls, 'kept nowhere: told, once').toEqual([[toldOf(kind, answer)]]);
        }

        // What the form holds now.
        if (way === 'stayed' && answer === 'landed') {
            expect(screen.queryByTestId('map-new-post-panel')).toBeNull();
            await plus();
        }
        const holds = answer === 'landed' ? (way !== 'stayed' && words === 'changed' ? 'Limes' : '') : (way !== 'stayed' && words === 'changed' ? 'Limes' : 'Lemons');
        await pick(kind);
        expect(box(TITLE_BOX[kind])!.value).toBe(holds);
        if (kind === 'offer' || kind === 'need') {
            await act(async () => { window.dispatchEvent(new Event('pagehide')); });
            expect(readComposerPost(ME.publicKey)?.title ?? '', 'and so does the kept post').toBe(holds);
        }

        // A second press: whatever the form holds goes once more, and an empty form sends nothing.
        if (way === 'stayed' && answer !== 'landed' && words === 'changed') type(box(TITLE_BOX[kind])!, 'Limes');
        const next = box(TITLE_BOX[kind])!.value;
        if (next) await fill(kind, next);
        await press(submit()!);
        expect(sends.map(s => s.title)).toEqual(next ? ['Lemons', next] : ['Lemons']);
        expect(sends).toHaveLength(holds ? 2 : 1);
    });

    it('left for another tab and answered there: nothing is kept for the next visit', async () => {
        const sends = heldSends();
        let page!: ReturnType<typeof render>;
        await act(async () => { page = render(<MapPage identity={ME} openNewPost initialPostType="offer" />); });
        await fill('offer', 'Lemons');
        await press(submit()!);
        page.unmount();
        expect(readComposerPost(ME.publicKey)?.title).toBe('Lemons');
        await sends[0].answer('landed');
        expect(readComposerPost(ME.publicKey)).toBeNull();
    });

    it("words picked up under another kind go too: a poll's question left as an Offer's title", async () => {
        const sends = heldSends();
        await act(async () => { render(<MapPage identity={ME} />); });
        await plus();
        await fill('poll', 'Which day?');
        await press(submit()!);
        await press(within(form()).getByRole('button', { name: 'Close new post' }));
        await plus();
        await pick('offer');
        expect(box(TITLE_BOX.offer)!.value).toBe('Which day?');
        await sends[0].answer('landed');
        await pick('offer');
        expect(box(TITLE_BOX.offer)!.value).toBe('');
        expect(readComposerPost(ME.publicKey)).toBeNull();
    });

    it('an Offer that landed behind a poll written since: the poll stays, nothing is kept, and the next + asks what it is', async () => {
        const sends = heldSends();
        await act(async () => { render(<MapPage identity={ME} />); });
        await plus();
        await fill('offer', 'Lemons');
        await press(submit()!);
        await press(within(form()).getByRole('button', { name: 'Close new post' }));
        await plus();
        await press(within(form()).getByRole('button', { name: 'Back' }));
        await fill('poll', 'Lemons');
        await sends[0].answer('landed');
        expect(box(TITLE_BOX.poll)!.value).toBe('Lemons');
        expect(readComposerPost(ME.publicKey)).toBeNull();
        await press(within(form()).getByRole('button', { name: 'Close new post' }));
        await plus();
        expect(submit(), 'the chooser').toBeNull();
    });

    it('a kept Offer behind a poll that landed is still kept', async () => {
        const sends = heldSends();
        await act(async () => { render(<MapPage identity={ME} />); });
        await plus();
        await fill('offer', 'Lemons');
        await press(within(form()).getByRole('button', { name: 'Back' }));
        await press(within(form()).getByRole('button', { name: KIND_BUTTON.poll }));
        await fill('poll', 'Which day?');
        await press(submit()!);
        await press(within(form()).getByRole('button', { name: 'Close new post' }));
        await sends[0].answer('landed');
        await plus();
        expect(box(TITLE_BOX.offer)!.value).toBe('Lemons');
    });

    // A door that found the kept post in the form asks before it takes its place. Once that post is up there is nothing to ask.
    it.each([
        ['the other kind', { openNewPost: true, initialPostType: 'need' as const }, 'composer-kind-ask', ''],
        ["a tool's draft", { openDraft: { type: 'offer' as const, title: 'Seed swap', description: 'A box', category: 'food', credits: null, priceType: null, repeatable: false, cashAlsoNeeded: false } }, 'composer-replace-ask', 'Seed swap'],
    ])('a door asking over the post still going (%s) has its way once it lands', async (_name, door, ask, title) => {
        const sends = heldSends();
        let page!: ReturnType<typeof render>;
        await act(async () => { page = render(<MapPage identity={ME} openNewPost initialPostType="offer" />); });
        await fill('offer', 'Lemons');
        await press(submit()!);
        page.unmount();
        await act(async () => { render(<MapPage identity={ME} {...door} />); });
        expect(await screen.findByTestId(ask)).toBeTruthy();
        await sends[0].answer('landed');
        expect(screen.queryByTestId(ask)).toBeNull();
        expect(box(TITLE_BOX.offer)!.value).toBe(title);
        expect(within(form()).getByRole('button', { name: title ? KIND_BUTTON.offer : KIND_BUTTON.need })).toHaveAttribute('aria-pressed', 'true');
    });
});

/** An event ME hosts, as the node answers it to its host. */
const HOSTED = {
    id: 'ev-open', type: 'event', category: 'community', title: 'Working bee', description: 'Clearing the back garden', price_c: 0, priceType: 'fixed',
    authorPublicKey: ME.publicKey, authorCallsign: 'Wren', createdAt: '2026-09-01T00:00:00.000Z', active: true, status: 'active', repeatable: false,
    lat: -28.55, lng: 153.5, eventStartAt: '2090-01-01T00:00:00.000Z', eventEndAt: '2090-01-01T03:00:00.000Z', eventPlaceName: 'The hall', eventPrivateNote: '',
    eventState: 'scheduled', audienceScope: 'public', photos: ['https://node.example/p/0'], eventRsvps: [],
};
const CLOSE = () => press(within(form()).getByRole('button', { name: 'Close new post' }));
const said = () => vi.mocked(window.alert).mock.calls.map(c => c[0]);

describe('TOLD OR KEPT: a send that fails is said, or its words are still there; never neither', () => {
    /** `Lemons` sent, or the hosted event's title changed to it and saved. Its answer, when the test says. */
    async function sent(what: Kind | 'edit', fromDoor: boolean) {
        vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (filter?: any) => (filter?.id === HOSTED.id ? [HOSTED] : []) as any);
        const sends = heldSends();
        let editAnswer!: (how: Answer) => Promise<void>;
        vi.spyOn(api, 'updateMarketplacePost').mockImplementation(() => new Promise((resolve, reject) => {
            unanswered.add(reject);
            editAnswer = async how => { await act(async () => { answerWith(how, () => resolve({ success: true, post: HOSTED } as any), reject); }); };
        }));
        let page!: ReturnType<typeof render>;
        const door = what === 'edit' ? { editEventPostId: HOSTED.id, onEditEventHandled: () => {} } : fromDoor ? { openNewPost: true, initialPostType: what } : {};
        await act(async () => { page = render(<MapPage identity={ME} onNavigate={vi.fn()} {...door} />); });
        if (what === 'edit') {
            await screen.findByTestId('map-new-post-panel');
            type(box(TITLE_BOX.event)!, 'Lemons');
            await press(within(form()).getByRole('button', { name: 'Save changes' }));
            expect(api.updateMarketplacePost).toHaveBeenCalledTimes(1);
            return { page, answer: editAnswer };
        }
        if (!fromDoor) await plus();
        await fill(what, 'Lemons');
        await press(submit()!);
        expect(sends).toHaveLength(1);
        return { page, answer: sends[0].answer };
    }
    /** Whether the member finds the words sent: in the form that is open, in the one the next + opens, or kept in this browser. */
    async function kept(what: Kind | 'edit') {
        if (readComposerPost(ME.publicKey)?.title === 'Lemons') return true;
        if (!screen.queryByRole('button', { name: 'New Post' }) && !screen.queryByTestId('map-new-post-panel')) return false;
        if (!screen.queryByTestId('map-new-post-panel')) await plus();
        const kind = what === 'edit' ? 'event' : what;
        await pick(kind);
        return box(TITLE_BOX[kind])!.value === 'Lemons';
    }

    const LEAVES = ['stayed', '✕', 'another tab'] as const;
    const rows = ([...KINDS, 'edit'] as const).flatMap(what => LEAVES.flatMap(way => ANSWERS.map(answer => ({ what, way, answer }))));
    it.each(rows)('$what, $way, $answer', async ({ what, way, answer }) => {
        const { page, answer: answers } = await sent(what, way === 'another tab');
        if (way === '✕') await CLOSE();
        if (way === 'another tab') page.unmount();
        await answers(answer);
        const told = said();
        const inForm = screen.queryByTestId('post-refusal')?.textContent === REASON;
        if (answer === 'landed') { expect(told, 'landed: nothing to say').toEqual([]); return; }

        // Which it is, row by row.
        const lostEdit = what === 'edit' && answer === 'lost';
        if (lostEdit) expect(told, 'saved or not: neither is claimed').toEqual([LOST_ANSWER_WORDS.eventEdit]);
        else if (way === 'stayed') expect(inForm || told.length === 1, 'in the form').toBe(true);
        else if (what === 'edit') expect(told).toEqual([answer === 'refused' ? `The event could not be saved.\n\n${REASON}` : 'The event could not be saved.']);
        else if (way === 'another tab' && (what === 'poll' || what === 'event')) expect(told).toEqual([toldOf(what, answer)]);
        else expect(told, 'kept: silent').toEqual([]);
        const isTold = inForm || told.length > 0;
        const isKept = await kept(what);
        expect(isTold || isKept, 'told, or kept').toBe(true);
        if (way === 'stayed') expect(isKept, 'the form still has it').toBe(true);

        // The browser's own words for a lost answer are never what a member who left is told.
        if (way !== 'stayed') told.forEach(line => expect(line).not.toMatch(/fetch/i));
    });

    it('the sentence for an edit whose answer was lost claims neither', () => {
        expect(LOST_ANSWER_WORDS.eventEdit).toMatch(/may or may not have been saved/);
    });

    it.each(['poll', 'event'] as const)('a %s that failed while its page still had it: said as the member goes to another tab, and only then', async (what) => {
        const { page, answer } = await sent(what, false);
        await CLOSE();
        await answer('refused');
        expect(said()).toEqual([]);
        // The chooser shows none of its words: they have not been seen.
        await plus();
        expect(submit()).toBeNull();
        await CLOSE();
        page.unmount();
        expect(said()).toEqual([toldOf(what, 'refused')]);
    });

    it.each(['poll', 'event'] as const)('a %s that failed and was seen again in the form: the member has it, and is not told as they go', async (what) => {
        const { page, answer } = await sent(what, false);
        await CLOSE();
        await answer('lost');
        await plus();
        await pick(what);
        expect(box(TITLE_BOX[what])!.value).toBe('Lemons');
        page.unmount();
        expect(said()).toEqual([]);
    });

    it.each(['offer', 'need'] as const)('an %s that failed is kept past its page: not told as the member goes, and there on the next visit', async (what) => {
        const { page, answer } = await sent(what, false);
        await CLOSE();
        await answer('refused');
        page.unmount();
        expect(said()).toEqual([]);
        await act(async () => { render(<MapPage identity={ME} />); });
        await plus();
        expect(box(TITLE_BOX[what])!.value).toBe('Lemons');
    });

    it("an Offer this browser couldn't keep is told once its page has gone", async () => {
        vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
        const { page, answer } = await sent('offer', false);
        page.unmount();
        await answer('lost');
        expect(said()).toEqual([toldOf('offer', 'lost')]);
    });

    it("a copy of an event, which ✕ empties, is told while the page is still up", async () => {
        vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (filter?: any) => (filter?.id === HOSTED.id ? [HOSTED] : []) as any);
        const sends = heldSends();
        await act(async () => { render(<MapPage identity={ME} copyEventPostId={HOSTED.id} onCopyEventHandled={() => {}} />); });
        await screen.findByTestId('map-new-post-panel');
        await fill('event', 'Lemons');
        await press(submit()!);
        await CLOSE();
        await sends[0].answer('refused');
        expect(said()).toEqual([toldOf('event', 'refused')]);
    });

    it('a poll that failed unseen, its words then replaced by a door on the same page, is told there and then', async () => {
        const { page, answer } = await sent('poll', false);
        await CLOSE();
        await answer('lost');
        expect(said()).toEqual([]);
        await act(async () => { page.rerender(<MapPage identity={ME} onNavigate={vi.fn()} copyEventPostId={HOSTED.id} onCopyEventHandled={() => {}} />); });
        await waitFor(() => expect(box(TITLE_BOX.event)!.value).toBe('Working bee'));
        expect(said()).toEqual([toldOf('poll', 'lost')]);
    });

    it("a Need that landed after the member left, its topic's link refused: told, as nothing holds the link", async () => {
        const sends = heldSends();
        vi.mocked(linkForumThing).mockRejectedValueOnce(new Error('A topic can link at most 3 things.'));
        let page!: ReturnType<typeof render>;
        await act(async () => { page = render(<MapPage identity={ME} openDraft={{ type: 'need', title: 'Lemons', description: 'From a tree', category: 'food', credits: 2, priceType: 'fixed', repeatable: false, cashAlsoNeeded: false, forumTopicId: 'ft-7' }} />); });
        await screen.findByTestId('map-new-post-panel');
        await fill('need', 'Lemons');
        await press(submit()!);
        page.unmount();
        await sends[0].answer('landed');
        expect(said()).toEqual(['Your Need is posted, but it couldn’t be linked to the topic.']);
    });
});

const B = [-28.51, 153.51], C = [-28.52, 153.52], D = [-28.53, 153.53];
const LOCATE = async (how: 'found' | 'fails', [lat, lng] = D) => { await act(async () => { maps.at(-1)!.fire(how === 'found' ? 'locationfound' : 'locationerror', { latlng: { lat, lng } }); }); };
const askLocation = () => press(within(form()).getByRole('button', { name: /My location/ }));
/** The pin the post goes out with, or null when the form asks for one. */
async function pinSent() {
    const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'p1' } } as any);
    if (!within(form()).queryByText('✓ Location set')) {
        expect(submit()).toHaveTextContent('Say where');
        return null;
    }
    await press(submit()!);
    return [create.mock.calls[0][0].lat, create.mock.calls[0][0].lng];
}
async function anOffer() {
    await act(async () => { render(<MapPage identity={ME} />); });
    await plus();
    await fill('offer', 'Lemons');
}
/** The form with the pins there were: none (a fresh form asks for one), or each of these in turn. */
async function pinned(pins: number[][]) {
    await act(async () => { render(<MapPage identity={ME} />); });
    await plus();
    await pick('offer');
    for (const [lat, lng] of pins) await dropPin(lat, lng);
}
/** The rest of the Offer, its pin left as it is. */
async function theRest() {
    const had = !!within(form()).queryByText('✓ Location set');
    type(box(TITLE_BOX.offer)!, 'Lemons');
    type(box('Describe what you need/offer...')!, 'From my tree');
    type(box('Beans')!, '2');
    await press(within(form()).getByTestId('new-post-category'));
    await press(screen.getByTestId('new-post-category-sheet').querySelector<HTMLElement>('[data-category="food"]')!);
    await act(async () => { fireEvent.change(form().querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'p.jpg', { type: 'image/jpeg' })] } }); });
    await press(screen.getByRole('button', { name: 'Done' }));
    expect(!!within(form()).queryByText('✓ Location set')).toBe(had);
}

describe('PINS: one way into the pin step, and what each way out leaves', () => {
    const rows = (['Drop a pin', 'My location failing'] as const).flatMap(door => (['Cancel', 'Confirm'] as const).flatMap(out =>
        ([['no pin', []], ['one pin', [B]], ['two pins', [B, C]]] as const).map(([before, pins]) => ({ door, out, before, pins: pins as unknown as number[][] }))));
    it.each(rows)('$door, $before before, $out', async ({ door, out, pins }) => {
        await pinned(pins);
        if (door === 'Drop a pin') await press(within(form()).getByRole('button', { name: /Drop a pin/ }));
        else { await askLocation(); await LOCATE('fails'); }
        expect(step(), 'the step opens').toBeTruthy();
        // The same step whichever door: no pin until the member taps one.
        expect(within(step()!).getByRole('button', { name: 'Confirm' })).toBeDisabled();
        if (out === 'Confirm') await tapMap(D[0], D[1]);
        await inStep(out);
        expect(step()).toBeNull();
        await theRest();
        expect(await pinSent()).toEqual(out === 'Confirm' ? D : pins.at(-1) ?? null);
    });

    it('a pin tapped in the step and then cancelled is not the one that goes', async () => {
        await pinned([B, C]);
        await askLocation(); await LOCATE('fails');
        await tapMap(D[0], D[1]);
        await inStep('Cancel');
        await theRest();
        expect(await pinSent()).toEqual(C);
    });

    it('the step has one way in: only openPinStep turns it on', () => {
        const source = fs.readFileSync(path.join(__dirname, 'MapPage.tsx'), 'utf8');
        expect(source.match(/setPinDropMode\(true\)/g)).toHaveLength(1);
        expect(source.slice(source.indexOf('function openPinStep()'), source.indexOf('function cancelPinStep()'))).toContain('setPinDropMode(true)');
    });

    it('My location in time: the pin is where the member is', async () => {
        await pinned([B]);
        await askLocation(); await LOCATE('found');
        await theRest();
        expect(await pinSent()).toEqual(D);
    });

    // What happened to the form after My location was asked, and the pin it then holds: the late answer changes none of it.
    const late: Array<[string, () => Promise<void>, number[] | null]> = [
        ['a pin dropped by hand', () => dropPin(C[0], C[1]), C],
        ['the pin step opened, then cancelled', async () => { await press(within(form()).getByRole('button', { name: /Drop a pin/ })); await inStep('Cancel'); }, B],
        ['the form closed and opened again', async () => { await press(within(form()).getByRole('button', { name: 'Close new post' })); await plus(); }, null],
    ];
    it.each(late.flatMap(([what, happens, pin]) => (['found', 'fails'] as const).map(how => ({ what, happens, pin, how }))))('a location that $how after $what does nothing', async ({ happens, pin, how }) => {
        await anOffer();
        await dropPin(B[0], B[1]);
        await askLocation();
        await happens();
        await LOCATE(how);
        expect(step()).toBeNull();
        expect(await pinSent()).toEqual(pin);
    });

    // The form has moved on to something My location was not asked for. The late answer opens no pin step and places no pin.
    const chooser = () => press(within(form()).getByRole('button', { name: 'Back' }));
    const to = (kind: Kind) => press(within(form()).getByRole('button', { name: KIND_BUTTON[kind] }));
    const on: Array<[string, Kind, () => Promise<void>, () => void]> = [
        ['back on the chooser', 'offer', chooser, () => expect(submit(), 'the chooser').toBeNull()],
        ['the chooser, and the same kind again', 'offer', async () => { await chooser(); await to('offer'); }, () => expect(box(TITLE_BOX.offer)).toBeVisible()],
        ['an Offer turned into a poll', 'offer', async () => { await chooser(); await to('poll'); type(box(TITLE_BOX.poll)!, 'Which day?'); }, () => expect(box(TITLE_BOX.poll)!.value).toBe('Which day?')],
        ['an Offer turned into an event', 'offer', async () => { await chooser(); await to('event'); }, () => expect(box(TITLE_BOX.event)).toBeVisible()],
        ['an Offer turned into a Need', 'offer', () => to('need'), () => expect(within(form()).getByRole('button', { name: KIND_BUTTON.need })).toHaveAttribute('aria-pressed', 'true')],
        ['an event gone online', 'event', async () => { await press(await within(form()).findByRole('radio', { name: /Online/ })); }, () => expect(within(form()).getByRole('radio', { name: /Online/ })).toBeChecked()],
        ['an event gone online and back', 'event', async () => { const [here, online] = await within(form()).findAllByRole('radio'); await press(online); await press(here); }, () => expect(within(form()).getAllByRole('radio')[0]).toBeChecked()],
    ];
    it.each(on.flatMap(([what, kind, happens, there]) => (['found', 'fails'] as const).map(how => ({ what, kind, happens, there, how }))))('a location that $how after $what does nothing', async ({ kind, happens, there, how }) => {
        await act(async () => { render(<MapPage identity={ME} />); });
        await plus();
        await pick(kind);
        await askLocation();
        await happens();
        await LOCATE(how);
        expect(step(), 'no pin step').toBeNull();
        expect(form(), 'the form stays in view').toBeVisible();
        there();
        // And no pin went in behind it.
        if (submit()) await chooser();
        await to('offer');
        expect(within(form()).queryByText('✓ Location set')).toBeNull();
    });

    // The form emptied, or another's words put in it, with no pin there to take away: the answer was for the form as it was.
    const draft = { type: 'offer' as const, title: 'Seed swap', description: 'A box', category: 'food', credits: null, priceType: null, repeatable: false, cashAlsoNeeded: false };
    it.each((['found', 'fails'] as const).flatMap(how => (['Start fresh', "a tool's draft, Go on"] as const).map(what => ({ how, what }))))('a location that $how after $what does nothing', async ({ how, what }) => {
        await act(async () => { render(<MapPage identity={ME} />); });
        await plus();
        await pick('offer');
        type(box(TITLE_BOX.offer)!, 'Lemons');
        cleanup();
        let page!: ReturnType<typeof render>;
        await act(async () => { page = render(<MapPage identity={ME} />); });
        await plus();
        expect(box(TITLE_BOX.offer)!.value).toBe('Lemons');
        await askLocation();
        if (what === 'Start fresh') await press(within(form()).getByRole('button', { name: 'Start fresh' }));
        else {
            await act(async () => { page.rerender(<MapPage identity={ME} openDraft={draft} />); });
            await press(within(form()).getByRole('button', { name: 'Go on' }));
        }
        await LOCATE(how);
        expect(step()).toBeNull();
        expect(box(TITLE_BOX.offer)!.value).toBe(what === 'Start fresh' ? '' : 'Seed swap');
        expect(within(form()).queryByText('✓ Location set')).toBeNull();
    });

    it.each(['found', 'fails'] as const)('a location that %s after the form was closed: the next + is the form as it was left, not the pin step', async (how) => {
        await act(async () => { render(<MapPage identity={ME} />); });
        await plus();
        await pick('offer');
        await askLocation();
        await press(within(form()).getByRole('button', { name: 'Close new post' }));
        await LOCATE(how);
        await plus();
        expect(step()).toBeNull();
        expect(form()).toBeVisible();
        await pick('offer');
        expect(within(form()).queryByText('✓ Location set')).toBeNull();
    });

    it.each(['found', 'fails'] as const)('a location that %s in the middle of the pin step leaves the step to the member', async (how) => {
        await pinned([]);
        await askLocation();
        await press(within(form()).getByRole('button', { name: /Drop a pin/ }));
        await LOCATE(how);
        expect(step()).toBeTruthy();
        expect(within(step()!).getByRole('button', { name: 'Confirm' })).toBeDisabled();
    });

    it('My location tapped twice and failing once opens the step once, and Cancel still has the pin', async () => {
        await pinned([B]);
        await askLocation(); await askLocation();
        await LOCATE('fails');
        await inStep('Cancel');
        await theRest();
        expect(await pinSent()).toEqual(B);
    });
});

describe("QUESTIONS: a door's question answered on the chooser shows the form", () => {
    const draft = { type: 'offer' as const, title: 'Seed swap', description: 'A box', category: 'food', credits: null, priceType: null, repeatable: false, cashAlsoNeeded: false };
    /** An unfinished Offer kept, then the door over it, its question showing; then ‹. */
    async function onChooser(door: object, ask: string) {
        await act(async () => { render(<MapPage identity={ME} />); });
        await plus();
        await pick('offer');
        type(box(TITLE_BOX.offer)!, 'Lemons');
        cleanup();
        await act(async () => { render(<MapPage identity={ME} {...door} />); });
        expect(await screen.findByTestId(ask)).toBeTruthy();
        await press(within(form()).getByRole('button', { name: 'Back' }));
        expect(submit(), 'the chooser').toBeNull();
        expect(screen.getByTestId(ask)).toBeTruthy();
    }
    it.each([
        ["a tool's draft, Go on", { openDraft: draft }, 'composer-replace-ask', 'Go on', 'offer', 'Seed swap'],
        ['a door for a Need, Start fresh', { openNewPost: true, initialPostType: 'need' }, 'composer-kind-ask', 'Start fresh', 'need', ''],
        ['a door for a Need, Continue', { openNewPost: true, initialPostType: 'need' }, 'composer-kind-ask', 'Continue', 'offer', 'Lemons'],
    ] as const)('%s', async (_what, door, ask, answer, kind, title) => {
        await onChooser(door, ask);
        await press(within(screen.getByTestId(ask)).getByRole('button', { name: answer }));
        expect(screen.queryByTestId(ask)).toBeNull();
        expect(submit(), 'the form').not.toBeNull();
        expect(within(form()).getByRole('button', { name: KIND_BUTTON[kind] })).toHaveAttribute('aria-pressed', 'true');
        expect(box(TITLE_BOX[kind])!.value).toBe(title);
    });
});

describe('SHEETS: a form emptied closes what was open over it', () => {
    it.each([
        ['the category tiles', async () => press(within(form()).getByTestId('new-post-category')), () => screen.queryByTestId('new-post-category-sheet')],
        ['the pricing guide', async () => press(within(form()).getByRole('button', { name: /pricing guide/i })), () => screen.queryByRole('dialog', { name: /pricing/i })],
    ])('%s, open as the earlier send lands: closed, and not up over the next post', async (_what, open, sheet) => {
        const sends = heldSends();
        await act(async () => { render(<MapPage identity={ME} />); });
        await plus();
        await fill('offer', 'Lemons');
        await press(submit()!);
        await CLOSE();
        await plus();
        await open();
        expect(sheet()).not.toBeNull();
        await sends[0].answer('landed');
        expect(sheet()).toBeNull();
        await pick('offer');
        expect(sheet()).toBeNull();
    });
});

describe('PRESSES: a live button that is refused goes to the first field that is wrong', () => {
    const field = (name: string) => form().querySelector<HTMLElement>(`[data-field="${name}"]`)!;
    const each = async (count: string, lot = '') => {
        fireEvent.change(within(form()).getByDisplayValue('Total'), { target: { value: 'each' } });
        type(box('Beans')!, '2');
        type(within(form()).getByTestId('per-item-count'), count);
        type(within(form()).getByTestId('per-item-lot'), lot);
    };
    const at = (id: string, value: string) => type(form().querySelector<HTMLElement>(`#${id}`)!, value);
    const rows: Array<[string, Kind, () => Promise<void>, string]> = [
        ['a price of 2.555', 'offer', async () => type(box('Beans')!, '2.555'), 'price'],
        ['a price of 2.555', 'need', async () => type(box('Beans')!, '2.555'), 'price'],
        ['Each, with no count', 'offer', () => each(''), 'itemCount'],
        ['Each, one with a price for all', 'offer', () => each('1', '2'), 'itemLot'],
        ['a start in the past', 'event', async () => at('event-start', '2020-01-01T10:00'), 'event_start'],
        ['an end before its start', 'event', async () => at('event-end', '2089-01-01T10:00'), 'event_end'],
        ['both: the start, which comes first', 'event', async () => { at('event-start', '2020-01-01T10:00'); at('event-end', '2019-01-01T10:00'); }, 'event_start'],
        ['online, with a link that is none', 'event', async () => { await press(within(form()).getByRole('radio', { name: /Online/ })); at('event-link', 'nowhere'); }, 'event_link'],
        ['repeating until before it starts', 'event', async () => { type(form().querySelector<HTMLElement>('#event-repeat')!, 'weekly'); at('event-repeat-until', '2089-01-01'); }, 'event_repeat'],
        ['a third option left blank', 'poll', async () => { await press(within(form()).getByRole('button', { name: '+ Add option' })); }, 'option_2'],
        ['two options the same', 'poll', async () => type(within(form()).getAllByPlaceholderText(/^Option/)[1], 'saturday'), 'option_1'],
    ];
    it.each(rows)('%s (%s)', async (_what, kind, wrong, where) => {
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true } as any);
        await act(async () => { render(<MapPage identity={ME} />); });
        await plus();
        await fill(kind, 'Lemons');
        await waitFor(() => expect(within(form()).queryByRole('radio', { name: /Online/ }) !== null).toBe(kind === 'event'));
        await wrong();
        const went = vi.fn();
        Element.prototype.scrollIntoView = function (this: HTMLElement) { went(this.dataset.field); };
        expect(submit()).toHaveTextContent(POST_BUTTON[kind]);
        expect(submit()).toBeEnabled();
        await press(submit()!);
        expect(create).not.toHaveBeenCalled();
        expect(went.mock.calls).toEqual([[where]]);
        expect(field(where).contains(document.activeElement)).toBe(true);
        expect(document.activeElement!.matches('input, select')).toBe(true);
    });
});

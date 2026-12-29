/**
 * The Map's New Post, as tables (review of #3536):
 * - SENDS: a post that landed is never offered back, whichever way the member left, and the same words never go twice while
 *   one is still out (lib/composer-sends.ts). Every kind x way of leaving x answer x words.
 * - TOLD OR KEPT: a post, or an event's edit, that failed is told to the member or its words are kept, never neither. Every
 *   kind, and an edit, x way of leaving x answer. What only the page's form holds is told at once, and never again after.
 * - AUDIENCE: words written for a group never stand in a form set to Everyone unless the member set it so. Every kind x who it
 *   was for x way of leaving x way back; every answer the groups' list can give; and every way the page empties the form.
 * - SENT: the post goes to exactly who the Who sees it row showed as the button was pressed (DESIGN-market-small-screens-2612
 *   §5.4). Read off what is sent, never off the form's state: every kind x every answer the row can show x every way to it; a
 *   group left or closed meanwhile; a member of no group; an event's Copy and Edit; a photo that is ready late.
 * - HOST AND AUDIENCE: after any refusal, reload, lost role, closed group or lost connection, the next press sends exactly the host
 *   and the audience the form shows, or nothing. Who hosts x how the form was opened x what changed under it.
 * - PINS: one way into the pin step. Every way in x Cancel or Confirm x the pins there were before; and a late answer from My
 *   location after each thing that can happen to the pin first. Words that wait keep their pin, whichever way they come back;
 *   a pin placed for a group goes with the group's words.
 * - WHOSE PIN: an event's pin never reaches an Offer or a Need. Every way a pin is kept x every way the form is filled next:
 *   whose pin the form holds, whether it says "Location set", and what is sent.
 * - PRESSES: a live button whose press is refused goes to the first field that is wrong, and a greyed one to the first missing.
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
import { pickedPostPhotos } from '../components/PostPhotoPicker';
import { LOST_ANSWER_WORDS } from '@beanpool/core';

vi.mock('leaflet.markercluster', () => ({}));
/** A map that keeps its listeners, so a tap and a location answer reach them as Leaflet's would. */
const maps = vi.hoisted(() => [] as Array<{ fire: (name: string, e?: unknown) => void }>);
/** The markers on the map now, by where they stand: the form's preview pin, as these pages have no posts. */
const markers = vi.hoisted(() => new Map<object, number[]>());
vi.mock('leaflet', () => {
    const group = () => ({ clearLayers: vi.fn(), addLayer: vi.fn(), addTo: vi.fn().mockReturnThis(), on: vi.fn(), getVisibleParent: vi.fn() });
    const shape = () => ({ addTo: vi.fn().mockReturnThis(), setLatLng: vi.fn(), setRadius: vi.fn(), remove: vi.fn(), on: vi.fn(), getBounds: vi.fn() });
    const marker = (at: number[]) => {
        const m = { ...shape(), addTo: () => { markers.set(m, at); return m; }, setLatLng: (to: number[]) => { if (markers.has(m)) markers.set(m, to); }, remove: () => { markers.delete(m); } };
        return m;
    };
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
            marker, circle: shape, markerClusterGroup: group, layerGroup: group,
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
    markers.clear();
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
/** A button by its name, without working out the role of everything on the page: these tables press thousands. */
function btn(name: string | RegExp, inside: ParentNode = form()) {
    const found = [...inside.querySelectorAll<HTMLButtonElement>('button')].filter(b => {
        const own = b.getAttribute('aria-label') ?? b.textContent!.trim();
        return typeof name === 'string' ? own === name : name.test(own);
    });
    expect(found, `one button: ${name}`).toHaveLength(1);
    return found[0];
}
const box = (placeholder: string) => within(form()).queryByPlaceholderText(placeholder) as HTMLInputElement | null;
/** Typed as a member can: a box inside `inert` takes nothing. */
const type = (el: HTMLElement, value: string) => { if (!el.closest('[inert]')) fireEvent.change(el, { target: { value } }); };
const submit = () => within(form()).queryByTestId('new-post-submit') as HTMLButtonElement | null;
const tapMap = async (lat: number, lng: number) => { await act(async () => { maps.at(-1)!.fire('click', { latlng: { lat, lng } }); }); };
const step = () => screen.queryByTestId('new-post-pin-step');
const inStep = async (name: 'Cancel' | 'Confirm') => press(btn(name, step()!));
async function dropPin(lat = -28.55, lng = 153.5) {
    await press(btn(/Drop a pin/));
    await tapMap(lat, lng);
    await inStep('Confirm');
}
async function plus() { await press(btn('New Post', document)); await screen.findByTestId('map-new-post-panel'); }
async function pick(kind: Kind) {
    if (!submit()) await press(btn(KIND_BUTTON[kind]));
}
/** Everything a post of this kind needs that the form doesn't hold yet, under `title`; its pin too, unless told not to. */
async function fill(kind: Kind, title: string, pin = true) {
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
        await press(btn('Done', document));
    }
    if (pin && !within(form()).queryByText('✓ Location set')) await dropPin();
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
            // Silent only where the words sent are kept in this browser (an Offer, a Need): a reload empties the page's form.
            const kept = words === 'same' && (kind === 'offer' || kind === 'need');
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
const CLOSE = () => press(btn('Close new post'));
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
        else if (what === 'poll' || what === 'event') expect(told, 'held by the page at most: told there and then').toEqual([toldOf(what, answer)]);
        else expect(told, 'kept: silent').toEqual([]);
        const isTold = inForm || told.length > 0;
        const isKept = await kept(what);
        expect(isTold || isKept, 'told, or kept').toBe(true);
        if (way === 'stayed' || (way === '✕' && what !== 'edit')) expect(isKept, 'the form still has it').toBe(true);
        page.unmount();
        expect(said(), 'never told twice').toEqual(told);

        // The browser's own words for a lost answer are never what a member who left is told.
        if (way !== 'stayed') told.forEach(line => expect(line).not.toMatch(/fetch/i));
    });

    it('the sentence for an edit whose answer was lost claims neither', () => {
        expect(LOST_ANSWER_WORDS.eventEdit).toMatch(/may or may not have been saved/);
    });

    // The page's form is all that holds it, and a reload empties that without a word (review of #3536, r5068076029).
    it.each((['poll', 'event'] as const).flatMap(what => (['refused', 'lost'] as const).map(answer => ({ what, answer }))))('a $what $answer after ✕, the Map still open: told at once, its words still in the form, and never told again', async ({ what, answer }) => {
        const { page, answer: answers } = await sent(what, false);
        await CLOSE();
        expect(said()).toEqual([]);
        await answers(answer);
        expect(said()).toEqual([toldOf(what, answer)]);
        await plus();
        await pick(what);
        expect(box(TITLE_BOX[what])!.value).toBe('Lemons');
        expect(submit()).not.toHaveTextContent('Still sending…');
        await CLOSE();
        page.unmount();
        expect(said()).toEqual([toldOf(what, answer)]);
    });

    it.each(['poll', 'event'] as const)('a %s that fails with its words open in front of the member again: told, once', async (what) => {
        const { page, answer } = await sent(what, false);
        await CLOSE();
        await plus();
        await pick(what);
        expect(submit()).toHaveTextContent('Still sending…');
        await answer('lost');
        expect(said()).toEqual([toldOf(what, 'lost')]);
        expect(submit()).not.toHaveTextContent('Still sending…');
        page.unmount();
        expect(said()).toEqual([toldOf(what, 'lost')]);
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

    it('a poll that failed, its words then replaced by a door on the same page, was told at the failure and is not told again', async () => {
        const { page, answer } = await sent('poll', false);
        await CLOSE();
        await answer('lost');
        expect(said()).toEqual([toldOf('poll', 'lost')]);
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
        ['the form closed and opened again', async () => { await press(within(form()).getByRole('button', { name: 'Close new post' })); await plus(); }, B],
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

    // Noted by the web walk of 28 Dec: ✕ then + brought the words back and asked for the pin again.
    const BACK_BY: Array<[string, Kind[], (page: ReturnType<typeof render>) => Promise<void>]> = [
        ['the +', KINDS, () => plus()],
        ['a door for any kind', KINDS, async (page) => { await act(async () => { page.rerender(<MapPage identity={ME} openNewPost />); }); }],
        ['the Map left and come back to', ['offer', 'need'], async (page) => { page.unmount(); await act(async () => { render(<MapPage identity={ME} />); }); await plus(); }],
    ];
    it.each(BACK_BY.flatMap(([back, kinds, go]) => kinds.filter(k => k !== 'poll').map(kind => ({ kind, back, go }))))('$kind put away with ✕, back by $back: its pin is still there, and goes out with it', async ({ kind, go }) => {
        let page!: ReturnType<typeof render>;
        await act(async () => { page = render(<MapPage identity={ME} />); });
        await plus();
        await fill(kind, 'Lemons');
        await dropPin(B[0], B[1]);
        await press(btn('Close new post'));
        await go(page);
        await pick(kind);
        expect(box(TITLE_BOX[kind])!.value).toBe('Lemons');
        expect(within(form()).getByText('✓ Location set')).toBeInTheDocument();
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'p1' } } as any);
        await press(submit()!);
        expect([create.mock.calls[0]?.[0].lat, create.mock.calls[0]?.[0].lng]).toEqual(B);
    });

    // Review of #3571: an event is not a kept post, so only its title counted as written, and its pin went with the ✕.
    it.each(['a start time', 'a place name'] as const)('an event with %s and a pin but no title, put away with ✕: its pin is still there', async (what) => {
        await act(async () => { render(<MapPage identity={ME} />); });
        await plus();
        await pick('event');
        if (what === 'a start time') type(form().querySelector<HTMLElement>('#event-start')!, '2090-01-01T10:00');
        else type(box('The old bowls club')!, 'The hall');
        await dropPin(B[0], B[1]);
        await press(btn('Close new post'));
        await plus();
        await pick('event');
        expect(within(form()).getByText('✓ Location set')).toBeInTheDocument();
    });

    it("a group's event with a start time and a pin but no title, put away with ✕: it stays the group's, its pin with it", async () => {
        vi.spyOn(api, 'getGroups').mockResolvedValue([CREW, CHOIR] as any);
        await act(async () => { render(<MapPage identity={ME} />); });
        await plus();
        await pick('event');
        type(form().querySelector<HTMLElement>('#event-start')!, '2090-01-01T10:00');
        await waitFor(() => expect(whoRow()).toBeTruthy());
        await choose('Choir');
        await dropPin(B[0], B[1]);
        await press(btn('Close new post'));
        await plus();
        await pick('event');
        expect([whoSees(), (form().querySelector('#event-start') as HTMLInputElement).value]).toEqual(['Choir', '2090-01-01T10:00']);
        expect(within(form()).getByText('✓ Location set')).toBeInTheDocument();
    });

    it('a pin alone, nothing written, goes with the ✕', async () => {
        await pinned([B]);
        await press(btn('Close new post'));
        await plus();
        await pick('offer');
        expect(within(form()).queryByText('✓ Location set')).toBeNull();
    });

    // Its place was the group's to know, as its words were (THE AUDIENCE): the page never puts it in a form for Everyone.
    it.each(['over the open form', 'after ✕'] as const)("an Offer for a group, its pin set, then an event's door for everyone, %s: neither its words nor its pin", async (when) => {
        vi.spyOn(api, 'getGroups').mockResolvedValue([CREW, CHOIR] as any);
        let page!: ReturnType<typeof render>;
        await act(async () => { page = render(<MapPage identity={ME} />); });
        await plus();
        await fill('offer', 'Lemons');
        await waitFor(() => expect(whoRow()).toBeTruthy());
        await choose('Choir');
        if (when === 'after ✕') await press(btn('Close new post'));
        await act(async () => { page.rerender(<MapPage identity={ME} openNewPost initialPostType="event" />); });
        expect([box(TITLE_BOX.event)!.value, whoSees()]).toEqual(['', 'Everyone']);
        expect(within(form()).queryByText('✓ Location set')).toBeNull();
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

/**
 * WHOSE PIN (lib/composer-pins.ts; deciding review of #3580). An event's place can be someone's home, and the event waits after
 * ✕ on fields an Offer never shows. So its pin is the event's alone: no Offer or Need holds it, says "Location set" for it or
 * is sent with it, and the event still has it after. An Offer's or a Need's pin may stand in an event until one is placed there.
 */
describe("WHOSE PIN: an event's never reaches an Offer or a Need", () => {
    const A = [-28.61, 153.61];
    const EVENTS_PIN = B;
    let page!: ReturnType<typeof render>;
    const at = (id: string) => form().querySelector<HTMLInputElement>(`#${id}`)!;
    const located = () => !!within(form()).queryByText('✓ Location set');
    /** The form says it has a place, and the map shows that one place; or neither. */
    const holds = (place: number[] | null, what?: string) => expect([located(), [...markers.values()]], what).toEqual([!!place, place ? [place] : []]);
    const door = async (kind?: Kind) => {
        await act(async () => { page.rerender(<MapPage identity={ME} />); });
        await act(async () => { page.rerender(<MapPage identity={ME} openNewPost initialPostType={kind} />); });
        await screen.findByTestId('map-new-post-panel');
    };
    const toKind = async (kind: Kind) => { if (submit()) await press(btn('Back')); await press(btn(KIND_BUTTON[kind])); };
    const answer = (name: 'Continue' | 'Start fresh') => press(btn(name, within(form()).getByTestId('composer-kind-ask')));

    /** What makes the event wait: one field of its own, or its title. */
    const HAS = {
        'a start time': () => type(at('event-start'), '2090-01-01T10:00'),
        'an end': () => type(at('event-end'), '2090-01-01T12:00'),
        'a repeat': () => { type(at('event-start'), '2090-01-01T10:00'); type(at('event-repeat'), 'weekly'); type(at('event-start'), ''); expect(at('event-repeat').value).toBe('weekly'); },
        'a place name': () => type(at('event-place'), 'The hall'),
        'a title': () => type(box(TITLE_BOX.event)!, 'Lemons'),
    };
    type Has = keyof typeof HAS;
    /** The kept Offer waiting outside the form as the event is written. */
    type Kept = 'nothing kept' | 'an Offer kept with no pin' | 'an Offer kept with its own pin';
    type Next = [next: string, kind: Kind, go: () => Promise<void>, whose: "the event's" | "the Offer's own" | 'none'];
    const CLOSED = (go: () => Promise<void>) => async () => { await CLOSE(); expect([...markers.values()], 'put away: off the map').toEqual([]); await go(); };
    const WITH_NONE: Next[] = [
        ['✕, + and Offer', 'offer', CLOSED(async () => { await plus(); await toKind('offer'); }), 'none'],
        ['✕, + and Need', 'need', CLOSED(async () => { await plus(); await toKind('need'); }), 'none'],
        ['✕ and a door for an Offer', 'offer', CLOSED(() => door('offer')), 'none'],
        ['✕ and a door for a Need', 'need', CLOSED(() => door('need')), 'none'],
        ['✕, a door for any kind and Need', 'need', CLOSED(async () => { await door(); await toKind('need'); }), 'none'],
        ['Offer picked, never closed', 'offer', () => toKind('offer'), 'none'],
        ['Need picked, never closed', 'need', () => toKind('need'), 'none'],
        ['✕, + and Event', 'event', CLOSED(async () => { await plus(); await toKind('event'); }), "the event's"],
        ["✕ and an event's door", 'event', CLOSED(() => door('event')), "the event's"],
    ];
    const withKept = (offers: 'none' | "the Offer's own"): Next[] => [
        ['✕ and +', 'offer', CLOSED(plus), offers],
        ['✕ and a door for an Offer', 'offer', CLOSED(() => door('offer')), offers],
        ['✕, a door for a Need, Continue', 'offer', CLOSED(async () => { await door('need'); await answer('Continue'); }), offers],
        ['✕, a door for a Need, Start fresh', 'need', CLOSED(async () => { await door('need'); await answer('Start fresh'); }), 'none'],
        ['Offer picked, never closed', 'offer', () => toKind('offer'), offers],
        ['✕, + and Event', 'event', CLOSED(async () => { await plus(); await toKind('event'); }), "the event's"],
        ["✕ and an event's door", 'event', CLOSED(() => door('event')), "the event's"],
    ];
    const ROWS: Array<{ has: Has; kept: Kept; next: Next }> = [
        ...(Object.keys(HAS) as Has[]).flatMap(has => WITH_NONE.map(next => ({ has, kept: 'nothing kept' as const, next }))),
        ...withKept('none').map(next => ({ has: 'a start time' as const, kept: 'an Offer kept with no pin' as const, next })),
        ...withKept("the Offer's own").map(next => ({ has: 'a start time' as const, kept: 'an Offer kept with its own pin' as const, next })),
    ];

    /** The rest of the post filled in, its pin left as it is, and the button pressed: the kind and place it goes out with. */
    async function sent(kind: Kind) {
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'p1' } } as any);
        await fill(kind, 'Lemons', false);
        if (!located()) expect(submit()).toHaveTextContent(kind === 'event' ? '📍 Map location required' : 'Say where');
        await press(submit()!);
        return create.mock.calls.map(([post]) => [post.type, post.lat, post.lng]);
    }

    it.each(ROWS.map(row => ({ ...row, what: row.next[0], whose: row.next[3] })))("an event with $has and a pin, $kept; then $what: the pin is $whose", async ({ has, kept, next: [, kind, go, whose] }) => {
        await act(async () => { page = render(<MapPage identity={ME} />); });
        await plus();
        if (kept !== 'nothing kept') {
            await fill('offer', 'Lemons', false);
            if (kept === 'an Offer kept with its own pin') await dropPin(A[0], A[1]);
            await CLOSE();
            await door('event');
        } else await pick('event');
        HAS[has]();
        await dropPin(EVENTS_PIN[0], EVENTS_PIN[1]);
        await go();
        expect(submit(), 'a form, not the chooser').toBeTruthy();
        const place = whose === 'none' ? null : whose === "the event's" ? EVENTS_PIN : A;
        holds(place);
        // The event keeps its pin, whatever the form was meanwhile.
        if (kind !== 'event') {
            await toKind('event');
            holds(EVENTS_PIN, 'the event still has its own');
            await toKind(kind);
            holds(place);
        }
        expect(await sent(kind)).toEqual(place ? [[kind, ...place]] : []);
        if (place) return;
        await toKind('event');
        expect(await sent('event')).toEqual([['event', ...EVENTS_PIN]]);
    });

    /** An Offer or a Need with its own pin A, and what the form holds next. */
    const LISTED: Array<[string, (kind: 'offer' | 'need') => Promise<Kind>, number[] | null]> = [
        ['✕ and +', async (kind) => { await CLOSE(); await plus(); return kind; }, A],
        ['✕ and its own door', async (kind) => { await CLOSE(); await door(kind); return kind; }, A],
        ['✕, a door for the other, Continue', async (kind) => { await CLOSE(); await door(kind === 'offer' ? 'need' : 'offer'); await answer('Continue'); return kind; }, A],
        ['✕, a door for the other, Start fresh', async (kind) => { const other = kind === 'offer' ? 'need' : 'offer'; await CLOSE(); await door(other); await answer('Start fresh'); return other; }, null],
        ["✕ and an event's door: a place chosen for a listing may stand in an event", async () => { await CLOSE(); await door('event'); return 'event'; }, A],
        ['Event picked, a start and no pin of its own', async () => { await toKind('event'); HAS['a start time'](); return 'event'; }, A],
        ['Event picked, its own pin placed', async () => { await toKind('event'); await dropPin(B[0], B[1]); return 'event'; }, B],
        ['Event picked, its own pin placed, and back', async (kind) => { await toKind('event'); await dropPin(B[0], B[1]); await toKind(kind); return kind; }, A],
        ['Event picked, the pin step opened and cancelled, and back', async (kind) => { await toKind('event'); await press(btn(/Drop a pin/)); await tapMap(B[0], B[1]); await inStep('Cancel'); await toKind(kind); return kind; }, A],
    ];
    it.each((['offer', 'need'] as const).flatMap(kind => LISTED.map(([what, go, place]) => ({ kind, what, go, place }))))('$kind with its own pin, then $what', async ({ kind, go, place }) => {
        await act(async () => { page = render(<MapPage identity={ME} />); });
        await plus();
        await fill(kind, 'Lemons', false);
        await dropPin(A[0], A[1]);
        const now = await go(kind);
        holds(place);
        expect(await sent(now)).toEqual(place ? [[now, ...place]] : []);
    });

    // The event's words are the group's, its pin with them: they go before the form is for anyone else (THE AUDIENCE).
    const GROUPS: Array<[string, boolean, () => Promise<void>, Kind, string, 'kept' | 'none']> = [
        ['✕, + and Event', false, async () => { await CLOSE(); await plus(); await toKind('event'); }, 'event', 'Choir', 'kept'],
        ["✕ and an event's door", false, async () => { await CLOSE(); await door('event'); }, 'event', 'Choir', 'kept'],
        ['✕, + and Offer', false, async () => { await CLOSE(); await plus(); await toKind('offer'); }, 'offer', 'Choir', 'none'],
        ['✕ and +, an Offer for Everyone kept', true, async () => { await CLOSE(); await plus(); }, 'offer', 'Everyone', 'none'],
        ['✕, + and Event, an Offer for Everyone kept', true, async () => { await CLOSE(); await plus(); await toKind('event'); }, 'event', 'Everyone', 'none'],
    ];
    it.each(GROUPS)("a group's event with a start time and a pin, then %s", async (_what, kept, go, kind, who, its) => {
        vi.spyOn(api, 'getGroups').mockResolvedValue([CREW, CHOIR] as any);
        await act(async () => { page = render(<MapPage identity={ME} />); });
        await plus();
        if (kept) { await fill('offer', 'Lemons', false); await CLOSE(); await door('event'); } else await pick('event');
        HAS['a start time']();
        await waitFor(() => expect(whoRow()).toBeTruthy());
        await choose('Choir');
        await dropPin(EVENTS_PIN[0], EVENTS_PIN[1]);
        await go();
        expect(whoSees()).toBe(who);
        holds(its === 'kept' ? EVENTS_PIN : null);
        if (kind === 'event') expect(at('event-start').value).toBe(its === 'kept' ? '2090-01-01T10:00' : '');
        expect(await sent(kind)).toEqual(its === 'kept' ? [[kind, ...EVENTS_PIN]] : []);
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

    // A poll's and an event's button was dead until everything was in; an Offer's and a Need's went to what was missing.
    const MISSING: Array<[string, Kind, (() => Promise<void>) | null, string]> = [
        ['nothing in it', 'poll', null, 'title'],
        ['no answers', 'poll', async () => { for (const o of within(form()).getAllByPlaceholderText(/^Option/)) type(o, ''); }, 'option_0'],
        ['one answer', 'poll', async () => type(within(form()).getAllByPlaceholderText(/^Option/)[1], ''), 'option_1'],
        ['nothing in it', 'event', null, 'title'],
        ['no title', 'event', async () => type(box(TITLE_BOX.event)!, ''), 'title'],
        ['no start', 'event', async () => at('event-start', ''), 'event_start'],
        ['no pin', 'event', null, 'location'],
        ['no photo', 'event', async () => { await press(within(form()).getByRole('button', { name: /Remove photo/ })); }, 'photos'],
    ];
    it.each(MISSING)('greyed, with %s (%s): the press goes there, and nothing is sent', async (what, kind, without, where) => {
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true } as any);
        await act(async () => { render(<MapPage identity={ME} />); });
        await plus();
        if (what === 'no pin') { await pick(kind); type(box(TITLE_BOX.event)!, 'Lemons'); at('event-start', '2090-01-01T10:00'); }
        else if (without) { await fill(kind, 'Lemons'); await without(); }
        else await pick(kind);
        const went = vi.fn();
        Element.prototype.scrollIntoView = function (this: HTMLElement) { went(this.dataset.field); };
        expect(submit()).toHaveAttribute('aria-disabled', 'true');
        expect(submit()).toBeEnabled();
        await press(submit()!);
        expect(create).not.toHaveBeenCalled();
        expect(went.mock.calls).toEqual([[where]]);
        // The photo box has no control that takes the keys (its file input is out of sight): it is brought into view, as an Offer's is.
        if (where !== 'photos') expect(field(where).contains(document.activeElement)).toBe(true);
    });
});

/** Two groups; the words are written for the second, so a form that falls back to the first in the list is seen to. */
const CREW = { id: 'g1', name: 'Garden Crew', viewerRole: 'member', viewerStatus: 'active' };
const CHOIR = { id: 'g2', name: 'Choir', viewerRole: 'member', viewerStatus: 'active' };
/** The Who sees it row, which one answer it shows ('ask' while it shows none), and the member's pick on it. */
const whoRow = () => within(form()).queryByLabelText('Who sees it') as HTMLSelectElement | null;
const whoSees = () => { const row = whoRow(); return !row ? 'no row' : row.value === '' ? 'ask' : row.selectedOptions[0].textContent!; };
async function choose(who: string) {
    const option = [...whoRow()!.options].find(o => o.textContent === who && !o.disabled);
    expect(option, who).toBeTruthy();
    await act(async () => { fireEvent.change(whoRow()!, { target: { value: option!.value } }); });
}
const HELD_WORDS = 'This may have been written for a group only. Pick who can see it before you post.';

describe('AUDIENCE: words written for a group never stand in a form set to Everyone, unless the member set it so', () => {
    const groups = (list: unknown[]) => vi.spyOn(api, 'getGroups').mockResolvedValue(list as any);
    const held = () => within(form()).queryByTestId('audience-held');
    const chooser = async () => { if (submit()) await press(btn('Back')); };
    const toKind = async (kind: Kind) => { await chooser(); await press(btn(KIND_BUTTON[kind])); };
    async function forChoir() {
        await waitFor(() => expect(whoRow()).toBeTruthy());
        await choose('Choir');
        expect(sees()).toBe('Choir');
    }
    const sees = () => { const shown = whoSees(); expect(shown === 'ask').toBe(!!held()); return shown; };
    /** What a post went out for. */
    const sentFor = (body: any) => (body.audienceScope === 'group' ? body.targetGroupId : body.audienceScope);
    const written = (kind: Kind) => box(TITLE_BOX[kind])!.value;

    const LEFT = ['✕', 'another tab', 'a reload', '✕ while sending, refused', '✕ while sending, lost', 'another tab while sending, lost'] as const;
    const BACK = ['the +', 'a door for any kind', 'a door for its kind', "an event's Copy closed, then the +"] as const;
    const FOR = ['Everyone', 'Choir'] as const;
    const rows = KINDS.flatMap(kind => FOR.flatMap(who => LEFT.flatMap(left => BACK.map(back => ({ kind, who, left, back })))));
    it.each(rows)('$kind for $who, left by $left, back by $back', async ({ kind, who, left, back }) => {
        groups([CREW, CHOIR]);
        vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (filter?: any) => (filter?.id === HOSTED.id ? [HOSTED] : []) as any);
        const bodies: any[] = [];
        const sends = heldSends();
        const held1 = vi.mocked(api.createMarketplacePost).getMockImplementation()!;
        vi.mocked(api.createMarketplacePost).mockImplementation((body, ...rest) => { bodies.push(body); return held1(body, ...rest); });
        const props = { identity: ME, onNavigate: vi.fn() };
        let page!: ReturnType<typeof render>;
        await act(async () => { page = render(<MapPage {...props} />); });
        await plus();
        await fill(kind, 'Lemons');
        if (who === 'Choir') await forChoir();
        if (left.includes('sending')) {
            await press(submit()!);
            expect(bodies.map(sentFor)).toEqual([who === 'Choir' ? 'g2' : 'public']);
        }
        const samePage = left.startsWith('✕');
        if (samePage) await CLOSE();
        else if (left === 'a reload') {
            await act(async () => { window.dispatchEvent(new Event('pagehide')); });
            const stored = localStorage.getItem('beanpool_composer_draft');
            page.unmount();
            if (stored) localStorage.setItem('beanpool_composer_draft', stored);
        } else page.unmount();
        if (left.includes('sending')) await sends[0].answer(left.endsWith('refused') ? 'refused' : 'lost');

        // Back, on the page still there or on a new one.
        const show = async (door: object) => { await act(async () => { if (samePage) page.rerender(<MapPage {...props} {...door} />); else page = render(<MapPage {...props} {...door} />); }); };
        if (back.includes('Copy')) {
            await show({ copyEventPostId: HOSTED.id, onCopyEventHandled: () => {} });
            await waitFor(() => expect(box(TITLE_BOX.event)?.value).toBe('Working bee'));
            expect(sees(), "the Copy is its event's").toBe('Everyone');
            await CLOSE();
            await plus();
        } else if (back === 'the +') {
            if (!samePage) await show({});
            await plus();
        } else await show({ openNewPost: true, initialPostType: back === 'a door for its kind' ? kind : undefined });
        await screen.findByTestId('map-new-post-panel');

        // A poll and an event are held by their page alone, and a Copy takes the form; an Offer and a Need always come back.
        const kept = kind === 'offer' || kind === 'need' || (samePage && !back.includes('Copy'));
        await pick(kind);
        expect(written(kind)).toBe(kept ? 'Lemons' : '');
        expect(sees()).toBe(kept ? who : 'Everyone');

        // Under every other kind the title is carried to, too.
        for (const other of KINDS) {
            await toKind(other);
            if (written(other) === 'Lemons') expect(sees(), `under ${other}`).toBe(who);
        }
        if (!kept) return;
        // And it goes out for whom it was written.
        await toKind(kind);
        await fill(kind, 'Lemons');
        bodies.length = 0;
        await press(submit()!);
        expect(bodies.map(sentFor)).toEqual([who === 'Choir' ? 'g2' : 'public']);
    });

    // A group that can't be confirmed, and a post that doesn't say who it was for: the words, no answer, and nothing goes.
    const ANSWERS_NOW: Array<[string, () => void]> = [
        ['the member has left the group', () => { groups([CREW]); }],
        ['the group is gone and they have no other', () => { groups([]); }],
        ['they were taken out of it', () => { groups([CREW, { ...CHOIR, viewerStatus: 'removed' }]); }],
        ['the group closed', () => { groups([CREW, { ...CHOIR, closedAt: '2026-12-01T00:00:00Z' }]); }],
        ["the list hasn't answered", () => { vi.spyOn(api, 'getGroups').mockReturnValue(new Promise(() => {})); }],
        ["the list couldn't be read", () => { vi.spyOn(console, 'error').mockImplementation(() => {}); vi.spyOn(api, 'getGroups').mockRejectedValue(new TypeError('Failed to fetch')); }],
        ['it was kept with no word of who it was for', () => {
            groups([CREW, CHOIR]);
            const kept = JSON.parse(localStorage.getItem('beanpool_composer_draft')!);
            delete kept.post.audience;
            localStorage.setItem('beanpool_composer_draft', JSON.stringify(kept));
        }],
    ];
    const heldRows = (['offer', 'need'] as const).flatMap(kind => ANSWERS_NOW.flatMap(([why, now]) => (['the +', 'a door for any kind', 'a door for its kind'] as const).map(back => ({ kind, why, now, back }))));
    it.each(heldRows)('$kind, $why, back by $back: its words, and it can go under no kind until the member picks', async ({ kind, now, back }) => {
        groups([CREW, CHOIR]);
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'p1' } } as any);
        await act(async () => { render(<MapPage identity={ME} />); });
        await plus();
        await fill(kind, 'Lemons');
        await forChoir();
        cleanup();
        now();
        await act(async () => { render(<MapPage identity={ME} {...(back === 'the +' ? {} : { openNewPost: true, initialPostType: back === 'a door for its kind' ? kind : undefined })} />); });
        if (back === 'the +') await plus();
        await screen.findByTestId('map-new-post-panel');
        expect(written(kind)).toBe('Lemons');
        for (const under of [kind, ...KINDS.filter(k => k !== kind), kind]) {
            await toKind(under);
            await fill(under, 'Lemons');
            expect(sees(), `under ${under}`).toBe('ask');
            expect(held()).toHaveTextContent(HELD_WORDS);
            expect(submit()).toHaveTextContent('Who can see this?');
            await press(submit()!);
            expect(create, `under ${under}: nothing goes`).not.toHaveBeenCalled();
        }
        // The press on an Offer or a Need goes to the question, and stands on no answer.
        expect(document.activeElement).toBe(held());
        // Kept again as it stands, it is still not Everyone's.
        await act(async () => { window.dispatchEvent(new Event('pagehide')); });
        expect(readComposerPost(ME.publicKey)?.audience?.scope).toBe('group');
        await choose('Everyone');
        expect(sees()).toBe('Everyone');
        await press(submit()!);
        expect(create.mock.calls.map(c => sentFor(c[0]))).toEqual(['public']);
    });

    it('asked, the member can pick another of their groups', async () => {
        groups([CREW, CHOIR]);
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'p1' } } as any);
        await act(async () => { render(<MapPage identity={ME} />); });
        await plus();
        await fill('offer', 'Lemons');
        await forChoir();
        cleanup();
        groups([CREW]);
        await act(async () => { render(<MapPage identity={ME} />); });
        await plus();
        expect(sees()).toBe('ask');
        await choose('Garden Crew');
        expect(sees()).toBe('Garden Crew');
        await fill('offer', 'Lemons');
        await press(submit()!);
        expect(create.mock.calls.map(c => sentFor(c[0]))).toEqual(['g1']);
    });

    it.each(['late', 'after Try again'] as const)("the list answers %s: the post is the group's again, with nothing to pick", async (how) => {
        groups([CREW, CHOIR]);
        await act(async () => { render(<MapPage identity={ME} />); });
        await plus();
        await fill('offer', 'Lemons');
        await forChoir();
        cleanup();
        vi.spyOn(console, 'error').mockImplementation(() => {});
        let answer!: (list: unknown[]) => void;
        if (how === 'late') vi.spyOn(api, 'getGroups').mockReturnValue(new Promise(resolve => { answer = resolve as any; }));
        else vi.spyOn(api, 'getGroups').mockRejectedValue(new TypeError('Failed to fetch'));
        await act(async () => { render(<MapPage identity={ME} />); });
        await plus();
        expect(sees()).toBe('ask');
        const again = () => within(form()).queryByRole('button', { name: 'Try again' });
        if (how === 'late') { expect(again()).toBeNull(); await act(async () => { answer([CREW, CHOIR]); }); }
        else { groups([CREW, CHOIR]); await press(again()!); }
        expect(sees()).toBe('Choir');
    });

    it('its groups are asked for as the member’s own, not looked for in a page of everyone’s', async () => {
        const asked = groups([CREW]);
        await act(async () => { render(<MapPage identity={ME} />); });
        expect(asked.mock.calls).toEqual([[{ member: ME.publicKey }]]);
    });

    it('how far a public post travels, chosen before the group, never goes with it: kept, back and sent, it is local', async () => {
        groups([CREW, CHOIR]);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [{ publicKey: 'p'.repeat(64), name: 'Riverside', url: 'https://riverside.example' }] } as any);
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'p1' } } as any);
        await act(async () => { render(<MapPage identity={ME} />); });
        await plus();
        await fill('offer', 'Lemons');
        await press(within(form()).getByTestId('composer-reach-everywhere'));
        await forChoir();
        for (const leave of ['✕', 'another tab']) {
            await CLOSE();
            if (leave === 'another tab') { cleanup(); await act(async () => { render(<MapPage identity={ME} />); }); }
            await plus();
            expect(sees(), leave).toBe('Choir');
        }
        await fill('offer', 'Lemons');
        await press(submit()!);
        expect(create.mock.calls[0][0]).toMatchObject({ audienceScope: 'group', targetGroupId: 'g2', reach: 'local' });
        expect(create.mock.calls[0][0]).not.toHaveProperty('reachPeers');
    });

    // Every way the page itself empties or refills the form, with words for the group under every kind at once.
    const draft = { type: 'offer' as const, title: 'Seed swap', description: 'A box', category: 'food', credits: null, priceType: null, repeatable: false, cashAlsoNeeded: false };
    type Page = ReturnType<typeof render>;
    const again = async (page: Page, door: object) => { await act(async () => { page.rerender(<MapPage identity={ME} {...door} />); }); };
    const REFILLS: Array<[string, (page: Page) => Promise<void>]> = [
        ['Start fresh', async page => { await again(page, { openNewPost: true, initialPostType: 'need' }); await press(within(screen.getByTestId('composer-kind-ask')).getByRole('button', { name: 'Start fresh' })); }],
        ["a tool's draft, Go on", async page => { await again(page, { openDraft: draft }); await press(within(form()).getByRole('button', { name: 'Go on' })); }],
        ['a door for an event', async page => again(page, { openNewPost: true, initialPostType: 'event' })],
        ['a door for a poll', async page => again(page, { openNewPost: true, initialPostType: 'poll' })],
        ["an event's Copy", async page => { await again(page, { copyEventPostId: HOSTED.id, onCopyEventHandled: () => {} }); await waitFor(() => expect(box(TITLE_BOX.event)?.value).toBe('Working bee')); }],
        ["an event's Copy, closed, then the +", async page => { await again(page, { copyEventPostId: HOSTED.id, onCopyEventHandled: () => {} }); await waitFor(() => expect(box(TITLE_BOX.event)?.value).toBe('Working bee')); await CLOSE(); await plus(); }],
        ["an event's Edit, closed, then the +", async page => { await again(page, { editEventPostId: HOSTED.id, onEditEventHandled: () => {} }); await waitFor(() => expect(box(TITLE_BOX.event)?.value).toBe('Working bee')); await CLOSE(); await plus(); }],
        ["another group's door", async page => again(page, { openNewPost: true, initialGroupId: 'g1' })],
        ['✕ and the +', async () => { await CLOSE(); await plus(); }],
    ];
    it.each(REFILLS)('words for a group under an Offer, a poll and an event at once, then %s: none of them under Everyone, or another group', async (_what, refill) => {
        groups([CREW, CHOIR]);
        vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (filter?: any) => (filter?.id === HOSTED.id ? [HOSTED] : []) as any);
        let page!: Page;
        await act(async () => { page = render(<MapPage identity={ME} />); });
        await plus();
        await pick('event');
        await forChoir();
        type(form().querySelector<HTMLElement>('#event-place')!, 'Behind the hall');
        await toKind('poll');
        const [a, b] = within(form()).getAllByPlaceholderText(/^Option/);
        type(a, 'Tell Ana'); type(b, 'Wait');
        await toKind('offer');
        type(box(TITLE_BOX.offer)!, 'Surprise for Ana');
        await refill(page);
        const ours = /Surprise for Ana|Behind the hall|Tell Ana/;
        for (const kind of KINDS) {
            await toKind(kind);
            const words = [...form().querySelectorAll<HTMLInputElement>('input, textarea')].map(el => el.value).filter(w => ours.test(w));
            if (words.length > 0) expect(sees(), `${words.join(', ')} under ${kind}`).toBe('Choir');
        }
    });

    it('an event written for a group never goes out as one an enterprise hosts for everyone, whichever was picked first', async () => {
        groups([CREW, CHOIR]);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false, keeperOf: ['ent-1'] } as any);
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [{ publicKey: 'ent-1', name: 'The hall' }] } as any);
        const hosted = vi.spyOn(api, 'treasuryPostEvent').mockResolvedValue({ success: true, post: { id: 'e1' } } as any);
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'e1' } } as any);
        await act(async () => { render(<MapPage identity={ME} />); });
        await plus();
        await pick('event');
        const host = await waitFor(() => within(form()).getByLabelText('Post as') as HTMLSelectElement);
        await act(async () => { fireEvent.change(host, { target: { value: 'ent:ent-1' } }); });
        expect(sees()).toBe('Everyone');
        await toKind('offer');
        await forChoir();
        await toKind('event');
        expect(sees()).toBe('Choir');
        expect((within(form()).getByLabelText('Post as') as HTMLSelectElement).value).toBe('me');
        await fill('event', 'Lemons');
        await press(submit()!);
        expect(hosted).not.toHaveBeenCalled();
        expect(create.mock.calls.map(c => sentFor(c[0]))).toEqual(['g2']);
    });

    it('only the member turns a form from a group: the page goes through audienceBecomes', () => {
        const source = fs.readFileSync(path.join(__dirname, 'MapPage.tsx'), 'utf8');
        const calls = (name: string) => source.split('\n').filter(line => new RegExp(`(?<!function )\\b${name}\\(`).test(line)).map(line => line.trim());
        // audienceBecomes itself, chooseAudience itself, and the ✕, which only marks it put away.
        expect(calls('setAudience')).toEqual(['setAudience(next);', 'setAudience(next);', 'else setAudience({ ...audience, kept: true });']);
        // The member's own choices: the row; an event's Post as, for a group and for an enterprise.
        const chosen = calls('chooseAudience');
        expect(chosen).toHaveLength(3);
        expect(chosen.filter(line => line.includes('EVERYONE')), "the row's Everyone, and an enterprise's event").toHaveLength(2);
    });
});

describe('SENT: a post goes to exactly who the row showed when the button was pressed', () => {
    const NAME: Record<string, string> = { g1: 'Garden Crew', g2: 'Choir' };
    const WHO = ['Everyone', 'Garden Crew', 'Choir'] as const;
    type Who = (typeof WHO)[number];
    /** Who a request is for, read as the node reads it: Everyone only when it says so and names no group. */
    const sentTo = (body: any) => (body.audienceScope === 'group' && NAME[body.targetGroupId]) || (body.audienceScope === 'public' && !('targetGroupId' in body) && 'Everyone') || `unclear: ${body.audienceScope} ${body.targetGroupId}`;
    const groups = (list: unknown[]) => vi.spyOn(api, 'getGroups').mockResolvedValue(list as any);
    /** Every post asked of the node, with its answers in turn: true for one that lands (and once they run out), or the refusal. */
    function node(...answers: Array<true | Error>) {
        const bodies: any[] = [];
        vi.spyOn(api, 'createMarketplacePost').mockImplementation(async (body) => {
            bodies.push(body);
            const next = answers.shift() ?? true;
            if (next !== true) throw next;
            return { success: true, post: { id: `p${bodies.length}` } } as any;
        });
        return bodies;
    }
    const REFUSED = () => Object.assign(new Error('You must be an active member of the target group.'), { status: 403 });
    /** Presses the button, and holds what went to what the row (and, for a group, the button) said. */
    async function post(bodies: any[], who: Who) {
        const shown = whoSees();
        expect(shown === 'no row' ? 'Everyone' : shown).toBe(who);
        if (who === 'Everyone') expect(submit()!.textContent).not.toMatch(/Garden Crew|Choir/);
        else expect(submit()).toHaveTextContent(new RegExp(` to ${who}$`));
        const before = bodies.length;
        await press(submit()!);
        expect(bodies.slice(before).map(sentTo)).toEqual([who]);
    }
    const props = { identity: ME, onNavigate: vi.fn() };
    let page!: ReturnType<typeof render>;
    const show = async (door: object = {}) => { await act(async () => { page = render(<MapPage {...props} {...door} />); }); };
    const again = async (door: object) => { await act(async () => { page.rerender(<MapPage {...props} {...door} />); }); };
    const crewDoor = { openNewPost: true, initialGroupId: 'g1' };
    const listed = () => waitFor(() => expect(whoRow()).toBeTruthy());

    /** Every way to a filled form: the kinds it can carry, who it can be for, and the steps. */
    const WAYS_TO: Array<[string, { kinds?: Kind[]; who?: Who[]; go: (kind: Kind, who: Who) => Promise<void> }]> = [
        ['the +, picked on the row', { go: async (kind, who) => { await show(); await plus(); await pick(kind); await listed(); await choose(who); await fill(kind, 'Lemons'); } }],
        ['the +, every answer tried first', { go: async (kind, who) => { await show(); await plus(); await fill(kind, 'Lemons'); await listed(); for (const w of [...WHO, who]) await choose(w); } }],
        ['the +, picked under another kind', { go: async (kind, who) => { await show(); await plus(); await pick(kind === 'poll' ? 'offer' : 'poll'); await listed(); await choose(who); await press(btn('Back')); await fill(kind, 'Lemons'); } }],
        ['a door without a group, the row left alone', { who: ['Everyone'], go: async (kind) => { await show({ openNewPost: true, initialPostType: kind }); await fill(kind, 'Lemons'); } }],
        ['a door without a group, picked on the row', { go: async (kind, who) => { await show({ openNewPost: true, initialPostType: kind }); await listed(); await choose(who); await fill(kind, 'Lemons'); } }],
        ["the group's own door, the row left alone", { who: ['Garden Crew'], go: async (kind) => { await show(crewDoor); await fill(kind, 'Lemons'); } }],
        ["the group's own door, then picked on the row", { go: async (kind, who) => { await show(crewDoor); await pick(kind); await listed(); await choose(who); await fill(kind, 'Lemons'); } }],
        ["the group's own door on a page already open on another audience", { who: ['Garden Crew'], go: async (kind) => { await show(); await plus(); await fill(kind, 'Limes'); await listed(); await choose('Choir'); await again(crewDoor); await fill(kind, 'Lemons'); } }],
        ['an unfinished post, put away and opened again', { go: async (kind, who) => { await show(); await plus(); await fill(kind, 'Lemons'); await listed(); await choose(who); await CLOSE(); await plus(); await pick(kind); expect(box(TITLE_BOX[kind])!.value).toBe('Lemons'); await fill(kind, 'Lemons'); } }],
        ['an unfinished post, back from another tab', { kinds: ['offer', 'need'], go: async (kind, who) => { await show(); await plus(); await fill(kind, 'Lemons'); await listed(); await choose(who); page.unmount(); await show(); await plus(); expect(box(TITLE_BOX[kind])!.value).toBe('Lemons'); await fill(kind, 'Lemons'); } }],
        ["the group's unfinished post, back by the group's own door", { kinds: ['offer', 'need'], who: ['Garden Crew'], go: async (kind) => { await show(); await plus(); await fill(kind, 'Lemons'); await listed(); await choose('Garden Crew'); page.unmount(); await show(crewDoor); await screen.findByTestId('map-new-post-panel'); expect(box(TITLE_BOX[kind])?.value).toBe('Lemons'); await fill(kind, 'Lemons'); } }],
        ["another's unfinished post, then the group's own door", { kinds: ['offer', 'need'], who: ['Garden Crew'], go: async (kind) => { await show(); await plus(); await fill(kind, 'Limes'); await listed(); await choose('Choir'); page.unmount(); await show(crewDoor); await fill(kind, 'Lemons'); } }],
        ["started fresh from the group's own door", { kinds: ['offer', 'need'], who: ['Garden Crew'], go: async (kind) => { await show(); await plus(); await fill(kind, 'Limes'); await listed(); await choose('Garden Crew'); page.unmount(); await show(crewDoor); await press(await screen.findByRole('button', { name: 'Start fresh' })); expect(box(TITLE_BOX[kind])?.value ?? '').toBe(''); await fill(kind, 'Lemons'); } }],
        ["an event's Copy, whoever the event was for", { kinds: ['event'], go: async (kind, who) => {
            const id = who === 'Everyone' ? undefined : who === 'Choir' ? 'g2' : 'g1';
            const source = { ...HOSTED, audienceScope: id ? 'group' : 'public', ...(id ? { targetGroupId: id } : {}) };
            vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (filter?: any) => (filter?.id === HOSTED.id ? [source] : []) as any);
            await show({ copyEventPostId: HOSTED.id, onCopyEventHandled: () => {} });
            await waitFor(() => expect(box(TITLE_BOX.event)?.value).toBe('Working bee'));
            await fill(kind, 'Lemons');
        } }],
        ["an event's Copy, then picked on the row", { kinds: ['event'], go: async (kind, who) => {
            vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (filter?: any) => (filter?.id === HOSTED.id ? [{ ...HOSTED, audienceScope: 'group', targetGroupId: 'g2' }] : []) as any);
            await show({ copyEventPostId: HOSTED.id, onCopyEventHandled: () => {} });
            await waitFor(() => expect(box(TITLE_BOX.event)?.value).toBe('Working bee'));
            await choose(who);
            await fill(kind, 'Lemons');
        } }],
    ];
    const ROWS = WAYS_TO.flatMap(([way, { kinds = KINDS, who = [...WHO], go }]) => kinds.flatMap(kind => who.map(w => ({ way, kind, who: w, go }))));
    it.each(ROWS)('$kind for $who: $way', async ({ kind, who, go }) => {
        groups([CREW, CHOIR]);
        const bodies = node();
        await go(kind, who);
        await post(bodies, who);
    });
    it.each(ROWS)('$kind for $who: $way; the send fails, and is pressed again', async ({ kind, who, go }) => {
        groups([CREW, CHOIR]);
        const bodies = node(new TypeError('Failed to fetch'), REFUSED());
        await go(kind, who);
        for (let i = 0; i < 3; i++) await post(bodies, who);
    });

    // The group can't take the post any more, and the page learns it only by the node's refusal.
    const GONE: Array<[string, unknown[]]> = [
        ['left', [CREW]],
        ['closed', [CREW, { ...CHOIR, closedAt: '2026-12-01T00:00:00Z' }]],
        ['only watched now', [CREW, { ...CHOIR, viewerRole: 'observer' }]],
        ['left, their only one', []],
    ];
    const MEANWHILE = GONE.flatMap(([why, list]) => KINDS.flatMap(kind => (list.length ? ['Everyone', 'Garden Crew'] as const : ['Everyone'] as const).map(then => ({ why, list, kind, then }))));
    it.each(MEANWHILE)('$kind for Choir, $why meanwhile: refused, it asks and sends nothing until the member picks $then', async ({ list, kind, then }) => {
        groups([CREW, CHOIR]);
        const bodies = node(REFUSED());
        await show();
        await plus();
        await fill(kind, 'Lemons');
        await choose('Choir');
        groups(list);
        await post(bodies, 'Choir');
        await waitFor(() => expect(whoSees()).toBe('ask'));
        expect(within(form()).getByTestId('audience-held')).toHaveTextContent(HELD_WORDS);
        expect(box(TITLE_BOX[kind])!.value, 'their words stay').toBe('Lemons');
        await press(submit()!);
        expect(bodies, 'asked: nothing goes').toHaveLength(1);
        await choose(then);
        await post(bodies, then);
    });

    it.each(KINDS)('%s from the door of a group that takes no post of theirs: it asks, and nothing goes', async (kind) => {
        groups([CHOIR, { ...CREW, viewerRole: 'observer' }]);
        const bodies = node();
        await show(crewDoor);
        await fill(kind, 'Lemons');
        expect(whoSees()).toBe('ask');
        await press(submit()!);
        expect(bodies).toEqual([]);
        await choose('Choir');
        await post(bodies, 'Choir');
    });

    it.each(KINDS)("%s from the group's own door, before the list of groups answers: nothing is said and nothing goes; then it is the group's", async (kind) => {
        let answer!: (list: unknown[]) => void;
        vi.spyOn(api, 'getGroups').mockReturnValue(new Promise(resolve => { answer = resolve as any; }));
        const bodies = node();
        await show(crewDoor);
        await fill(kind, 'Lemons');
        expect(whoSees()).toBe('ask');
        expect(within(form()).queryByTestId('audience-held')).toBeNull();
        await press(submit()!);
        expect(bodies).toEqual([]);
        await act(async () => { answer([CREW, CHOIR]); });
        await post(bodies, 'Garden Crew');
    });

    it.each(KINDS)('%s by a member of no group: no row, and it goes to Everyone', async (kind) => {
        const bodies = node();
        await show();
        await plus();
        await fill(kind, 'Lemons');
        expect(whoRow()).toBeNull();
        await post(bodies, 'Everyone');
    });

    it.each(['public', 'group'] as const)("an event's Edit (%s) shows no row and sends no audience: who sees it is fixed when it is made", async (audienceScope) => {
        groups([CREW, CHOIR]);
        const bodies = node();
        const edit = vi.spyOn(api, 'updateMarketplacePost').mockResolvedValue({ success: true, post: HOSTED } as any);
        vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (filter?: any) => (filter?.id === HOSTED.id ? [{ ...HOSTED, audienceScope, ...(audienceScope === 'group' ? { targetGroupId: 'g2' } : {}) }] : []) as any);
        await show({ editEventPostId: HOSTED.id, onEditEventHandled: () => {} });
        await waitFor(() => expect(box(TITLE_BOX.event)?.value).toBe('Working bee'));
        expect(whoRow()).toBeNull();
        type(box(TITLE_BOX.event)!, 'Lemons');
        await press(submit()!);
        expect(edit).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(edit.mock.calls[0])).not.toMatch(/audience|targetGroup/i);
        expect(bodies).toEqual([]);
    });

    it('a host picked for one audience never comes back with another: an enterprise is let go once a group is picked', async () => {
        groups([CREW, { ...CHOIR, viewerRole: 'convenor' }]);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false, keeperOf: ['ent-1'] } as any);
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [{ publicKey: 'ent-1', name: 'The hall' }] } as any);
        const hosted = vi.spyOn(api, 'treasuryPostEvent').mockResolvedValue({ success: true, post: { id: 'e1' } } as any);
        const bodies = node();
        await show();
        await plus();
        await pick('event');
        const host = () => within(form()).getByLabelText('Post as') as HTMLSelectElement;
        await waitFor(() => expect(host()).toBeTruthy());
        const hostIs = async (value: string) => { await act(async () => { fireEvent.change(host(), { target: { value } }); }); };
        await hostIs('ent:ent-1');
        await press(btn('Back'));
        await pick('offer');
        await choose('Garden Crew');
        await choose('Everyone');
        await press(btn('Back'));
        await pick('event');
        expect(host().value, 'the enterprise went with Everyone, and is not back').toBe('me');
        await hostIs('group:g2');
        expect(whoSees()).toBe('Choir');
        await choose('Garden Crew');
        expect(host().value).toBe('me');
        await choose('Choir');
        expect(host().value).toBe('me');
        await choose('Everyone');
        await fill('event', 'Lemons');
        await post(bodies, 'Everyone');
        expect(hosted).not.toHaveBeenCalled();
    });

    // ── HOST AND AUDIENCE (the review of #3549; the phone's table is who-sees-it-sent-render.test.ts) ──
    const MINE = { ...CHOIR, viewerRole: 'convenor' };
    const CHANGES: Record<string, { why: string; asks: boolean; now: () => void }> = {
        nothing: { why: 'nothing changed', asks: false, now: () => {} },
        closed: { why: 'Choir closed', asks: true, now: () => { groups([CREW, { ...MINE, closedAt: '2026-12-01T00:00:00Z' }]); } },
        convenor: { why: 'they no longer convene Choir', asks: false, now: () => { groups([CREW, CHOIR]); } },
        left: { why: 'they are no longer in Choir', asks: true, now: () => { groups([CREW]); } },
        // The list read before stands until another is read.
        offline: { why: 'no connection', asks: false, now: () => { vi.spyOn(api, 'getGroups').mockRejectedValue(new TypeError('Failed to fetch')); } },
        keeper: { why: 'they no longer keep the hall', asks: false, now: () => { keeps([]); } },
    };
    const OF_CHOIR = ['nothing', 'closed', 'convenor', 'left', 'offline'];
    const keeps = (keys: string[]) => {
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false, keeperOf: keys } as any);
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: keys.map(publicKey => ({ publicKey, name: 'The hall' })) } as any);
    };
    const hostBox = () => within(form()).queryByLabelText('Post as') as HTMLSelectElement | null;
    /** Who hosts, as Post as shows it; with nothing to pick, the member. */
    const hostShown = () => hostBox()?.selectedOptions[0]?.textContent ?? 'Me';
    const BY: Record<string, string> = { Me: 'me', Choir: 'me', 'The hall': 'ent-1', 'The enterprise': 'ent-1' };
    /** Every post asked of the node, by the member or as an enterprise; each refused. */
    function refusing() {
        const sent: Array<[string, string]> = [];
        vi.spyOn(api, 'createMarketplacePost').mockImplementation(async (body) => { sent.push(['me', sentTo(body)]); throw REFUSED(); });
        vi.spyOn(api, 'treasuryPostEvent').mockImplementation(async (enterprise, body) => { sent.push([enterprise, sentTo(body)]); throw REFUSED(); });
        return sent;
    }
    /** Presses the button: what goes is what the form shows, or nothing while it asks. */
    async function tap(sent: Array<[string, string]>, kind: Kind) {
        const [by, who] = [kind === 'event' ? hostShown() : 'Me', whoSees()];
        const before = sent.length;
        await press(submit()!);
        expect(sent.slice(before), `the form: ${by}, ${who}`).toEqual(who === 'ask' ? [] : [[BY[by], who === 'no row' ? 'Everyone' : who]]);
    }
    /** From a filled form for `who`: the change, two presses the node refuses, then the member's own answers. */
    async function throughTheChange(sent: Array<[string, string]>, kind: Kind, change: string, who: Who, reopen?: () => Promise<void>) {
        const shows = who === 'Choir' && CHANGES[change].asks ? 'ask' : who;
        expect(whoSees()).toBe(who);
        CHANGES[change].now();
        await tap(sent, kind);
        await waitFor(() => expect(whoSees()).toBe(shows));
        await tap(sent, kind);
        if (reopen) { await reopen(); await tap(sent, kind); }
        expect(whoSees(), 'nobody has picked since').toBe(shows);
        if (shows === 'ask') expect(within(form()).getByTestId('audience-held')).toHaveTextContent(HELD_WORDS);
        // Their own answer stands, also when the list turns round again under it: Choir is back, and theirs.
        if (kind !== 'event' || BY[hostShown()] === 'me') {
            await choose('Garden Crew');
            groups([CREW, MINE]);
            await tap(sent, kind);
            await tap(sent, kind);
            expect(whoSees()).toBe('Garden Crew');
        }
        await choose('Everyone');
        await tap(sent, kind);
        expect(whoSees()).toBe('Everyone');
    }
    /** An event's Copy, opened by its door. */
    async function openCopy(of: object) {
        vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (filter?: any) => (filter?.id === HOSTED.id ? [{ ...HOSTED, ...of }] : []) as any);
        await show({ copyEventPostId: HOSTED.id, onCopyEventHandled: () => {} });
        await waitFor(() => expect(box(TITLE_BOX.event)?.value).toBe('Working bee'));
    }
    const COPIES: Record<string, { of: object; who: Who; host: string }> = {
        'a Copy of their own for Everyone': { of: {}, who: 'Everyone', host: 'Me' },
        "a Copy of Choir's": { of: { audienceScope: 'group', targetGroupId: 'g2' }, who: 'Choir', host: 'Choir' },
        'a Copy of one for Garden Crew': { of: { audienceScope: 'group', targetGroupId: 'g1' }, who: 'Garden Crew', host: 'Me' },
        "a Copy of the hall's": { of: { authorPublicKey: 'ent-1' }, who: 'Everyone', host: 'The hall' },
    };
    const EVENTS = ['new', ...Object.keys(COPIES)].flatMap(opened => ['left alone', 'Me', 'Choir', 'The hall'].flatMap(picked => {
        const of = [COPIES[opened]?.host ?? 'Me', picked];
        const changes = ['nothing', ...(of.includes('Choir') ? OF_CHOIR.slice(1) : []), ...(of.includes('The hall') ? ['keeper'] : [])];
        return changes.map(change => ({ opened, picked, change, why: CHANGES[change].why }));
    }));
    it.each(EVENTS)('host and audience: an event, $opened, Post as $picked: $why', async ({ opened, picked, change }) => {
        groups([CREW, MINE]);
        keeps(['ent-1']);
        const sent = refusing();
        const copy = COPIES[opened];
        if (copy) await openCopy(copy.of);
        else { await show(); await plus(); await pick('event'); }
        await waitFor(() => expect([...hostBox()!.options].map(o => o.textContent)).toEqual(['Me', 'The hall', 'Choir']));
        await fill('event', 'Lemons');
        if (picked !== 'left alone') await act(async () => { fireEvent.change(hostBox()!, { target: { value: [...hostBox()!.options].find(o => o.textContent === picked)!.value } }); });
        const as = picked === 'left alone' ? copy?.host ?? 'Me' : picked;
        expect(hostShown()).toBe(as);
        const who = as === 'Choir' ? 'Choir' : as === 'The hall' ? 'Everyone' : copy?.who ?? 'Everyone';
        // Put away and opened again with its words. A Copy put away is gone.
        await throughTheChange(sent, 'event', change, who, copy ? undefined : async () => { await CLOSE(); await plus(); await pick('event'); await fill('event', 'Lemons'); });
    });

    it.each([['before the lists of theirs answer', null], ['once they no longer keep it', []]] as const)("host and audience: a Copy of the hall's, sent %s: Post as names the enterprise it goes out from", async (_when, keys) => {
        if (keys) keeps([...keys]);
        else vi.spyOn(api, 'getBalance').mockReturnValue(new Promise(() => {}));
        const sent = refusing();
        await openCopy({ authorPublicKey: 'ent-1' });
        await fill('event', 'Lemons');
        expect(hostShown()).toBe('The enterprise');
        await tap(sent, 'event');
        await tap(sent, 'event');
        expect(sent).toHaveLength(2);
        await act(async () => { fireEvent.change(hostBox()!, { target: { value: 'me' } }); });
        await tap(sent, 'event');
        expect(sent.at(-1)).toEqual(['me', 'Everyone']);
    });

    const LISTINGS = [['offer', 'new'], ['offer', 'a kept draft'], ['offer', "the List sheet's"], ['need', 'new'], ['need', 'a kept draft'], ['poll', 'new']] as Array<[Kind, string]>;
    it.each(LISTINGS.flatMap(([kind, opened]) => OF_CHOIR.map(change => ({ kind, opened, change, why: CHANGES[change].why }))))('host and audience: $kind for Choir, $opened: $why', async ({ kind, opened, change }) => {
        groups([CREW, MINE]);
        const sent = refusing();
        if (opened === "the List sheet's") await show({ openDraft: { type: 'offer', title: 'Lemons', description: 'A box', category: 'food', credits: 2, priceType: 'fixed', repeatable: false, cashAlsoNeeded: false } });
        else { await show(); await plus(); }
        await fill(kind, 'Lemons');
        await listed();
        await choose('Choir');
        if (opened === 'a kept draft') { page.unmount(); await show(); await plus(); expect(box(TITLE_BOX[kind])!.value).toBe('Lemons'); await fill(kind, 'Lemons'); await listed(); }
        await throughTheChange(sent, kind, change, 'Choir');
    });

    // A tool's Offer ticked for the shop, then for a group: the tick's place says why it isn't going in, it goes without the shop, and
    // the next Offer is no part of it (the phone's half: shop-composer-offer.test.ts).
    it("an Offer ticked for the shop, then for a group: says why it doesn't go in, and the next Offer has no shop left over", async () => {
        const SAYS = "An Offer for a group doesn't go in your shop: a shop shows only what everyone can see.";
        groups([CREW, CHOIR]);
        vi.stubGlobal('fetch', async (url: string) => (url.endsWith('/api/shops/mine')
            ? { ok: true, status: 200, json: async () => ({ shop: { id: 'shop-1', name: 'Wren', ownerName: 'Wren', ownerPublicKey: ME.publicKey, category: 'tools', counts: { things: 1, available: 1, toBorrow: 0, toBuy: 1, out: 0, newThisWeek: 0 }, paused: false, backOn: null, photoUrl: null } }) }
            : { ok: false, status: 404, json: async () => ({}) }));
        try {
            const bodies = node();
            await show({ openDraft: { type: 'offer', title: 'Lemons', description: 'A box', category: 'food', credits: 2, priceType: 'fixed', repeatable: false, cashAlsoNeeded: false, shop: true } });
            await fill('offer', 'Lemons');
            const tick = () => within(form()).queryByTestId('composer-shop-toggle');
            const note = () => within(form()).queryByTestId('composer-shop-group-note');
            await waitFor(() => expect(tick()).toHaveAttribute('aria-checked', 'true'));
            await listed();
            expect(note()).toBeNull();
            await choose('Choir');
            expect([tick(), note()?.textContent]).toEqual([null, SAYS]);
            await choose('Everyone');
            expect(note()).toBeNull();
            expect(tick(), 'as they left it').toHaveAttribute('aria-checked', 'true');
            // Unticked: nothing was asked for, so nothing is said.
            await press(tick()!);
            await choose('Choir');
            expect(note()).toBeNull();
            await choose('Everyone');
            await press(tick()!);
            await choose('Choir');
            await post(bodies, 'Choir');
            expect(bodies[0]).not.toHaveProperty('shopId');
            await plus();
            await fill('offer', 'Limes');
            expect([tick(), note()]).toEqual([null, null]);
            await post(bodies, 'Everyone');
            expect(bodies[1]).not.toHaveProperty('shopId');
        } finally { vi.unstubAllGlobals(); }
    });

    it.each(Object.keys(CHANGES))("host and audience: an event's Edit, saved again after a refusal (%s): neither is ever sent", async (change) => {
        groups([CREW, MINE]);
        keeps(['ent-1']);
        const edit = vi.spyOn(api, 'updateMarketplacePost').mockRejectedValueOnce(REFUSED()).mockResolvedValue({ success: true, post: HOSTED } as any);
        vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (filter?: any) => (filter?.id === HOSTED.id ? [{ ...HOSTED, audienceScope: 'group', targetGroupId: 'g2' }] : []) as any);
        await show({ editEventPostId: HOSTED.id, onEditEventHandled: () => {} });
        await waitFor(() => expect(box(TITLE_BOX.event)?.value).toBe('Working bee'));
        type(box(TITLE_BOX.event)!, 'Lemons');
        CHANGES[change].now();
        await press(submit()!);
        expect([whoSees(), hostBox()]).toEqual(['no row', null]);
        await press(submit()!);
        expect(edit).toHaveBeenCalledTimes(2);
        expect(JSON.stringify(edit.mock.calls.map(c => c[2]))).not.toMatch(/audience|targetGroup|author|ent-1|g2/i);
    });

    // A photo still being prepared as the form changes hands: `then` is the form it finds when it is ready.
    const PHOTO = 'data:image/jpeg;base64,LATE';
    const LATE: Array<[string, Who, boolean, () => Promise<void>]> = [
        ['✕, then the group’s own door', 'Everyone', false, async () => { await CLOSE(); await again(crewDoor); }],
        ['✕, then the +, then Everyone picked', 'Choir', false, async () => { await CLOSE(); await plus(); await choose('Everyone'); }],
        ['✕, then the group’s own door, the post for another group', 'Choir', false, async () => { await CLOSE(); await again(crewDoor); }],
        ['the group’s own door over the open form', 'Everyone', false, async () => { await again(crewDoor); }],
        ['✕, then the +', 'Choir', true, async () => { await CLOSE(); await plus(); }],
        ['✕, then its own door', 'Garden Crew', true, async () => { await CLOSE(); await again(crewDoor); }],
        ['the row changed in the open form', 'Everyone', true, async () => { await choose('Choir'); }],
    ];
    it.each(LATE)('a photo picked in a form for its audience and ready late, after %s (it was for %s): in the form is %s', async (_what, who, lands, then) => {
        groups([CREW, CHOIR]);
        await show();
        await plus();
        await pick('offer');
        await listed();
        await choose(who);
        type(box(TITLE_BOX.offer)!, 'Lemons');
        let ready!: () => void;
        vi.mocked(pickedPostPhotos).mockReturnValueOnce(new Promise(resolve => { ready = () => resolve({ photos: [PHOTO], leftOut: 0 }); }));
        await act(async () => { fireEvent.change(form().querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'p.jpg', { type: 'image/jpeg' })] } }); });
        await then();
        await act(async () => { ready(); });
        expect(!!screen.queryByAltText('photo 1')).toBe(lands);
        await act(async () => { window.dispatchEvent(new Event('pagehide')); });
        const kept = readComposerPost(ME.publicKey);
        if (kept?.photos.includes(PHOTO)) expect(lands).toBe(true);
    });

    // Nothing else written: the ✕ keeps no words, so it keeps no group either, and a photo still being prepared for the group goes
    // with it (the note of #3545's review; closed by #3549, held here for every kind and every way back).
    const NOTHING_WRITTEN: Array<[string, () => Promise<void>]> = [
        ['the +', () => plus()],
        ['a door without a group', () => again({ openNewPost: true })],
        ['the +, once it is ready', async () => {}],
    ];
    it.each(KINDS.filter(k => k !== 'poll').flatMap(kind => NOTHING_WRITTEN.map(([back, go]) => ({ kind, back, go }))))('$kind: a photo picked for a group, nothing else written, ✕, then $back: never in a form for Everyone', async ({ kind, go }) => {
        groups([CREW, CHOIR]);
        await show();
        await plus();
        await pick(kind);
        await listed();
        await choose('Choir');
        let ready!: () => void;
        vi.mocked(pickedPostPhotos).mockReturnValueOnce(new Promise(resolve => { ready = () => resolve({ photos: [PHOTO], leftOut: 0 }); }));
        await act(async () => { fireEvent.change(form().querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'p.jpg', { type: 'image/jpeg' })] } }); });
        await CLOSE();
        await go();
        await act(async () => { ready(); });
        if (!screen.queryByTestId('map-new-post-panel')) await plus();
        await pick(kind);
        expect(whoSees()).toBe('Everyone');
        expect(screen.queryByAltText('photo 1')).toBeNull();
        expect(readComposerPost(ME.publicKey)).toBeNull();
    });

    // The enterprise picked for Everyone, then a group reached by the page rather than the row: the enterprise is let go there
    // too, so the member's Everyone afterwards is from them.
    it.each(['✕, then the group’s own door', 'the group’s own door over the open form'] as const)('an enterprise picked to host, %s, then Everyone picked: the member hosts', async (way) => {
        groups([CREW, CHOIR]);
        keeps(['ent-1']);
        const sent = refusing();
        await show();
        await plus();
        await pick('event');
        await waitFor(() => expect(hostBox()).toBeTruthy());
        await fill('event', 'Lemons');
        await act(async () => { fireEvent.change(hostBox()!, { target: { value: 'ent:ent-1' } }); });
        expect(hostShown()).toBe('The hall');
        if (way.startsWith('✕')) await CLOSE();
        await again(crewDoor);
        await pick('event');
        expect([hostShown(), whoSees()]).toEqual(['Me', 'Garden Crew']);
        await choose('Everyone');
        await fill('event', 'Lemons');
        expect(hostShown(), 'the enterprise went when the group came').toBe('Me');
        await tap(sent, 'event');
        expect(sent).toEqual([['me', 'Everyone']]);
    });

    // The group's own unfinished post, whatever put it outside the form on this page: its own door brings it back.
    it.each(['put away with ✕', "set aside by an event's Copy"] as const)("the group's unfinished Offer, %s, comes back by the group's own door", async (how) => {
        groups([CREW, CHOIR]);
        vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (filter?: any) => (filter?.id === HOSTED.id ? [HOSTED] : []) as any);
        const bodies = node();
        await show();
        await plus();
        await fill('offer', 'Lemons');
        await listed();
        await choose('Garden Crew');
        await CLOSE();
        if (how.includes('Copy')) {
            await again({ copyEventPostId: HOSTED.id, onCopyEventHandled: () => {} });
            await waitFor(() => expect(box(TITLE_BOX.event)?.value).toBe('Working bee'));
            await CLOSE();
        }
        await again(crewDoor);
        expect(box(TITLE_BOX.offer)?.value).toBe('Lemons');
        await fill('offer', 'Lemons');
        await post(bodies, 'Garden Crew');
    });

    it("a listing also asked for on the global community never goes there once it is a group's", async () => {
        const source = fs.readFileSync(path.join(__dirname, 'MapPage.tsx'), 'utf8');
        const sends = source.split('\n').filter(line => /void showEventOnGlobal\(/.test(line)).map(line => line.trim());
        expect(sends).toHaveLength(2);
        for (const line of sends) expect(line).toMatch(/^if \(alsoOnGlobal && (sent\.)?audienceScope === 'public' && /);
    });
});

describe('PINS: the button that set the pin is the one lit', () => {
    const lit = () => [/My location/, /Drop a pin/].map(name => within(form()).getByRole('button', { name }).getAttribute('aria-pressed'));
    it('Drop a pin, Confirm: Drop a pin, not My location', async () => {
        await pinned([B]);
        expect(lit()).toEqual(['false', 'true']);
    });
    it('My location: My location', async () => {
        await pinned([]);
        await askLocation(); await LOCATE('found');
        expect(lit()).toEqual(['true', 'false']);
    });
    it('the step opened after My location and cancelled: My location again', async () => {
        await pinned([]);
        await askLocation(); await LOCATE('found');
        await press(within(form()).getByRole('button', { name: /Drop a pin/ }));
        await inStep('Cancel');
        expect(lit()).toEqual(['true', 'false']);
    });
});

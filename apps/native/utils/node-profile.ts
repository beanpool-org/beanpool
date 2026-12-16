/**
 * What kind of node a community is, as the node says itself: `profile` and `features` from
 * `GET /api/community/info` (public; apps/server/src/config/node-profile.ts), fetched per node and
 * kept on this phone so a screen can read it without waiting for the network.
 *
 * Two profiles exist. `local` is every community node: invites, Beans, the Commons. `global` is the
 * worldwide lobby at global.beanpool.org (design: scratch/global-node/DESIGN-global-profile-fable.md):
 * anyone may join with one sign-in instead of an invite, and Beans are off.
 *
 * A node that says nothing about its profile is `local`: every node before the profile existed was
 * one. A feature a node does not mention is left out rather than guessed, so each reader decides what
 * "not said" means for it (the tabs keep today's strip; the open door stays shut).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import { GLOBAL_NODE_URL } from './global-node-url';
import { readRecoveryCopiesRule, type RecoveryCopiesRule } from './vault-config';
import { addressOf, featureModeFor, normaliseLang, saysNames, saysNoHome, shapeFeaturesOf, word, type FeatureMode, type Lang, type SaidAddresses, type ShowcaseFeature, type WordKey } from '@beanpool/core';

/** The worldwide community's one address (utils/global-node-url.ts, which imports nothing). */
export { GLOBAL_NODE_URL };

export type NodeProfileName = 'local' | 'global';

/** The switches the app reads. Each is optional: a node older than the profile says none of them. */
export interface NodeFeatures {
    beans?: boolean;
    escrow?: boolean;
    enterprises?: boolean;
    openJoin?: boolean;
    knocks?: boolean;
    distanceSearch?: boolean;
    /** Owners and admins can pin a post for 1, 3 or 7 days (DESIGN-pinning-fable.md §2). Hidden when not said. */
    pins?: boolean;
    /**
     * The ids a member can star here, in the picker's order (apps/server config/node-profile.ts, #3408 slice I2): the
     * Market's For You panel draws a chip only for these (core interestsShown, slice I4), so a star never quietly goes out
     * on a server that would drop it. A capability of the build, the same in the community's info and a member's answer.
     * A server from before it says none, and the Market's 17 categories are drawn, as before. What can be starred, never who.
     */
    interestIds?: readonly string[];
    probation?: boolean;
    autoHideReports?: boolean;
    autoMute?: boolean;
    guestListingsOnly?: boolean;
    /** A poll here can offer a typed Other (apps/server engine/poll-other.ts). An older node says nothing, and the maker isn't asked. */
    pollOther?: boolean;
    /** A nearly empty Market shows a few example cards (utils/example-listings.ts). */
    exampleListings?: boolean;
    /** Members propose and vote on formal Decisions here. Off on the worldwide community (Marty, 2026-09-27). */
    decisions?: boolean;
    /** Members make invites here, and an invite joins someone. Off on the worldwide community (Marty, 2026-10-01). */
    invites?: boolean;
    /**
     * The 12-words door (two-doors design §2): anyone may join with 12 words and a moment of the phone's work, beside a
     * sign-in. Only the worldwide community, and only while its operator hasn't made a sign-in required. A node that
     * doesn't say has no 12-words door: its door looks exactly as before.
     */
    wordsDoor?: boolean;
    /** The node is in a private preview: only its members and the people its owner or an admin invites get in, and a
     *  visitor sees nothing. The door offers an invite only. A node that doesn't say is not in one. */
    privatePreview?: boolean;
    /**
     * A switched-off feature is shown from the sample community, Example Valley, rather than hidden (the showcase,
     * scratch/global-node/DESIGN-global-showcase-fable.md §4): the worldwide community's, overridable. A node that
     * doesn't say hides what it has off, as before: an operator who turned a feature off meant it.
     */
    showcase?: boolean;
    /**
     * Who may invite here (the door, apps/server config/door.ts): `members` (any member, every community until now),
     * `admins` (only its owners and admins, the community's choice) or `open` (the worldwide community: anyone joins with
     * a sign-in, and nobody makes invites). A node from before the door says nothing: any member, as before.
     */
    door?: NodeDoor;
    /**
     * The community gives each member's phone the listings near the member's area: the nearest `max` within `radiusKm`
     * (the worldwide one, design DESIGN-global-sync-by-area §2). Signup then asks for a rough area (utils/member-area.ts).
     * A node that doesn't say gives every listing, as before.
     */
    nearbyListings?: { radiusKm: number; max: number };
    /**
     * The phone holds only the members it has a reason to show and fetches the rest by key (the worldwide one, design
     * DESIGN-global-members-by-area §2.2; utils/members-on-demand.ts): no whole directory read, no everyone-delta. A node
     * that doesn't say is read as before.
     */
    membersOnDemand?: boolean;
    /**
     * The node carries an online event to its members (DESIGN-event-times §9 and amendment 2): it has event times, and an
     * event with no pin reaches every member, not only its host, on a node that syncs by area. The event form offers
     * "Online" only then. A node that doesn't say (every node before it, and #1937 alone) is off: such a node either
     * refuses an online event ("An event needs a place on the map") or, on the worldwide one, holds it in its host's set
     * alone (the #1946 review, finding 1, measured).
     */
    onlineEvents?: boolean;
    /** A member can ask an admin to invite someone here (core offersInviteAsk). */
    inviteAsks?: boolean;
    /**
     * Anyone can join in a minute (the global node; DESIGN-global-member-privacy-fable.md §1): a new event's "Only people I
     * let in" starts ticked, and the form says who reads the note. A node that doesn't say is a local community.
     */
    openMembership?: boolean;
    /**
     * A first message from someone new waits as a request until accepted (design §4).
     */
    dmRequests?: boolean;
    /**
     * The community's known floor for confirmed members (design §4.2, S5), in whole hundredths of a Bean (the node kept the
     * name; 100000 is a floor of 1,000 Beans): core's communityShapeLines writes it through formatHundredths.
     */
    knownFloor?: number;
    /**
     * Who decides a removal (apps/server config/removal-decider.ts), in a member's read: "How this community works" says the
     * rule (core removalDeciderLine). Absent from a node older than slice J3, which then draws no line.
     */
    removalDecider?: 'automatic' | 'everyone' | 'jury';
    /**
     * The rule's two lines, which a member's read says beside the floor (apps/server config/features-for.ts): the community's
     * public settings, not a member's. "How this community works" states the rule from them, on every way into it.
     */
    debtLinePct?: number;
    quietDays?: number;
    /**
     * Members may share a listing or an event outside the community (front doors S6, utils/peek.ts): a link that opens that
     * one post, without names or faces, for seven days. The phone offers "Share outside the community" and Settings'
     * Shared outside only then. A node that doesn't say (turned off, the worldwide one, a node from before it) offers
     * only the members' link, as before.
     */
    shareOutside?: boolean;
    /**
     * This community takes messages from other communities and lets its members send to them (the owner's switch, on by
     * default: the mailbox, apps/server engine/relay-mail.ts). An older node says nothing, and the phone offers no address card.
     */
    outsideMessages?: boolean;
    /**
     * A convenor may invite someone from another community into a group's chat (apps/server config/node-profile.ts, said
     * only where `groupGuests` and `outsideMessages` are both on). Kept so a screen that offers the invitation can read it;
     * a node that doesn't say takes no guests.
     */
    groupGuests?: boolean;
    /**
     * Whether this community keeps members' locked contact lists (apps/server config/contact-copies.ts, the owner's choice
     * under How this community works; in `features` on the community's info and a member's answer, after the profile's own
     * switches: config/features-for.ts ReaderFeatures). A node that doesn't say is from before the choice.
     */
    contacts?: boolean;
    /**
     * The community tells a member when a neighbour posts a Need in a category they starred (`market.asked`, cold start N3;
     * core askedPushOn). The What are you into? card says so and Settings → Notifications shows its switch only then: a
     * node that doesn't say (the worldwide one, Beans off, a node from before it) sends no such push and takes no switch.
     */
    askedPush?: boolean;
    /**
     * The community tells its members when someone posts an event for all of them (`event.new`, notifications NEa; core
     * newEventPushOn): at most once a day each, under its own switch (`notify_new_events`), which Settings → Notifications
     * shows only then (slice NEb). A node that doesn't say (the worldwide one, a node from before it) sends no such push and
     * takes no switch.
     */
    newEventPush?: boolean;
    /**
     * Local knowledge is read in Learn here (@beanpool/core knowledge.ts, DESIGN-local-knowledge-fable.md §2.9): on a local
     * community, off on the worldwide one. Unlike the older switches a node that doesn't say is OFF, not on: a server from
     * before Learn has none (knowledgeFeatureMode reads `=== true`).
     */
    knowledge?: boolean;
    /**
     * This node takes up an Offer priced for each one (DESIGN-per-item-price-fable.md §6; core perItemOffered): the create and
     * edit forms offer the unit Each only then. Absent until every slice is merged, and from a node older than the unit: off.
     */
    perItem?: boolean;
    /**
     * This node lets an enterprise's keeper take up a member's Offer priced for each one for the enterprise, in one tap
     * (POST /api/treasury/:t/take-up, the market-stall slice 1). Absent from an older node: no "Buy for {enterprise}" (slice 2).
     */
    enterpriseTakeUp?: boolean;
    /**
     * This node lets a member Pay now: take up an Offer priced for each one and release it in one tap
     * (POST /api/marketplace/posts/pay-now, the market-stall slice 6). Absent from an older node: no "Pay now".
     */
    payNow?: boolean;
    /**
     * This node accepts `yearly` (per year) and `per_kg` (per kilo) price units on Needs and Offers (core kgYearPriceUnitsOffered).
     * Absent on older nodes, which refuse them on create and edit: forms hide both units there.
     */
    priceUnitsKgYear?: boolean;
    /**
     * This node stores a voice line as one (apps/server engine/voice-lines.ts, voice V2; core voiceLinesOn): direct and locked
     * group chats offer the microphone only then. A node that doesn't say is from before it, and stores a voice line as words
     * with a sound no one can play (a live community, 14 Nov): off, the composer exactly as before voice.
     */
    voiceLines?: boolean;
    /**
     * This community has a forum (apps/server engine/forum.ts; core forumOn): on from the start, members only, until its
     * owners switch it off. The Chat tab's top is then Chats · Forum (core chatSides, slice T0). A node that doesn't say has
     * none, or is from before it: the title "Chat", as before.
     */
    forum?: boolean;
    /**
     * Anyone may read this community's forum (the worldwide one; apps/server config/node-profile.ts, slice F7; core
     * forumPublicOn): a visitor there gets the Forum tab in Chat's place, "From the forum" on Home, and the public pages'
     * "Open in the app" (utils/forum-public.ts, utils/forum-link.ts). The node says it only where its forum is on and
     * public, never in a private preview. A node that doesn't say keeps its forum for its members.
     */
    forumPublic?: boolean;
    /**
     * This node sends the forum's notices and takes the member's Forum switch (`notify_forum`; apps/server
     * engine/forum-notices.ts, slice F5; core forumNoticesOn): Settings → Notifications shows that switch only then. A node
     * that doesn't say (no forum, or from before F5) sends none and refuses the key.
     */
    forumNotices?: boolean;
    /**
     * This community takes bills (apps/server engine/bills.ts; core billsOn): the invite panel offers "Add a bill for them"
     * (slice B3), Your deals shows Bills and the bell a line for each bill waiting on the member (components/Bills.tsx, slice
     * B2). A node that doesn't say (the global community, or one from before bills) takes none.
     */
    bills?: boolean;
}

export type NodeDoor = 'open' | 'members' | 'admins';
const DOORS: ReadonlyArray<NodeDoor> = ['open', 'members', 'admins'];

/** The numbers a member's read says beside the switches: the floor and the rule's two lines, kept and carried together. */
const NUMBER_KEYS = ['knownFloor', 'debtLinePct', 'quietDays'] as const;

/** A list the node sends among its features, of ids, kept as the strings it holds (slice I4: the interests it keeps). */
const LIST_KEYS = ['interestIds'] as const;

const FEATURE_KEYS: ReadonlyArray<Exclude<keyof NodeFeatures, 'door' | 'nearbyListings' | 'removalDecider' | typeof NUMBER_KEYS[number] | typeof LIST_KEYS[number]>> = [
    'pins',
    'pollOther',
    'beans', 'escrow', 'enterprises', 'openJoin', 'knocks', 'distanceSearch',
    'probation', 'autoHideReports', 'autoMute', 'guestListingsOnly', 'exampleListings', 'decisions', 'invites', 'wordsDoor',
    'privatePreview', 'showcase', 'membersOnDemand', 'onlineEvents', 'inviteAsks', 'openMembership', 'dmRequests', 'shareOutside',
    'askedPush', 'newEventPush', 'knowledge', 'perItem', 'enterpriseTakeUp', 'payNow', 'priceUnitsKgYear', 'voiceLines', 'forum', 'forumPublic', 'forumNotices', 'outsideMessages', 'bills',
    'groupGuests', 'contacts',
];

export interface NodeProfile {
    profile: NodeProfileName;
    features: NodeFeatures;
    /** When this phone last heard it from the node (ISO). */
    checkedAt: string;
    /**
     * Where Start a community's "How to run a node" leads on this node (apps/server config/start-community.ts), when it
     * names an address an app may open for a stranger. Absent: beanpool.org's (utils/start-community.ts runANodeUrl).
     */
    startCommunityUrl?: string;
    /**
     * The community's default language (`language` in its info; design §1, Marty's call M5), when it is one of the 25:
     * what this phone writes in when the member has chosen none and the phone's own language is not one of them.
     */
    language?: Lang;
    /**
     * The community's own names and numbers (`addresses` in its info: apps/server engine/own-addresses.ts
     * publishedAddresses), each a bare host in lower case. Absent from a node that doesn't say (one older than them).
     */
    addresses?: string[];
    /**
     * Where members' copies go here (`recoveryCopies` in its info; vault rethink VR2, utils/vault-config.ts): set from every
     * answer, `vault` for a node from before the rule. Absent from a copy an app from before the rule kept: never heard
     * here, which is not the same as the default (utils/copies-rule.ts).
     */
    recoveryCopies?: RecoveryCopiesRule;
    /**
     * Where the community lives now (`primaryAddress` in its info), only when it is one of `addresses`. When it isn't the
     * host this phone uses, the phone offers to follow it, after checking it is the same community (utils/address-follow.ts).
     */
    primaryAddress?: string;
    /** The names it had before (`formerAddresses` in its info), when it had any: never an address to go to. */
    formerAddresses?: string[];
    /**
     * What it says of its own names, whole, as @beanpool/core reads an address ({@link OwnNames}): what utils/community-homes.ts
     * weighs. `addresses` above are the hosts a link can be. Null: heard, and it says nothing of them, or more than are kept.
     * Absent only from a copy an older build kept, and read from its hosts (getCachedNodeProfile).
     */
    ownNames?: OwnNames | null;
    /**
     * It said it knows no address of its own now (core saysNoHome: none published, or `primaryAddress` null), so its server
     * sends nothing to another community (utils/message-anyone.ts). Absent: it has one, or doesn't say.
     */
    noHome?: true;
}

/**
 * A community's own names as its info says them, each in core's one spelling (address-list.ts addressOf, as its signed list
 * has them), an IPv6 number included. One left out would read as none of its names, whatever its signed list says (#3354
 * review, final re-check), so nothing else is asked of one.
 */
export interface OwnNames {
    addresses: string[];
    primaryAddress?: string;
    formerAddresses: string[];
    /** It says it leaves the names it lost out of `formerAddresses` (core community-homes.ts). */
    formerExcludesLost?: true;
}

/** More names than this are not kept, and not cut short either: the info then says nothing of them. */
const MAX_OWN_NAMES = 64;

/** {@link OwnNames} of an info answer, or of the copy of one this phone keeps; null when it says nothing of its names. */
function readOwnNames(said: SaidAddresses): OwnNames | null {
    if (!saysNames(said)) return null;
    const addresses = said.addresses as unknown[];
    const former = Array.isArray(said.formerAddresses) ? said.formerAddresses as unknown[] : [];
    if (addresses.length + former.length > MAX_OWN_NAMES) return null;
    const homes = (list: readonly unknown[]) => [...new Set(list.flatMap((a) => (typeof a === 'string' ? addressOf(a) ?? [] : [])))];
    const main = typeof said.primaryAddress === 'string' ? addressOf(said.primaryAddress) : null;
    return {
        addresses: homes(addresses), ...(main ? { primaryAddress: main } : {}), formerAddresses: homes(former),
        ...(said.formerExcludesLost === true ? { formerExcludesLost: true as const } : {}),
    };
}

/** A bare host as a node's info names its own: letters, digits, hyphens and dots, an optional port, nothing else. */
const OWN_HOST = /^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?(?::\d{1,5})?$/;
const MAX_ADDRESSES = 32;

/** Bare hosts in lower case, each once, at most 32; anything that isn't one is dropped. */
function ownHosts(list: readonly unknown[]): string[] {
    return [...new Set(list
        .filter((a): a is string => typeof a === 'string')
        .map((a) => a.trim().toLowerCase())
        .filter((a) => OWN_HOST.test(a)))].slice(0, MAX_ADDRESSES);
}

/** `addresses`, `primaryAddress` and `formerAddresses` of an info answer: hosts only; the primary only when it is one of `addresses`. */
function ownAddresses(addresses: unknown, primary: unknown, former: unknown): Pick<NodeProfile, 'addresses' | 'primaryAddress' | 'formerAddresses'> {
    if (!Array.isArray(addresses)) return {};
    const hosts = ownHosts(addresses);
    const before = Array.isArray(former) ? ownHosts(former) : [];
    const p = typeof primary === 'string' ? primary.trim().toLowerCase() : null;
    return { addresses: hosts, ...(p && hosts.includes(p) ? { primaryAddress: p } : {}), ...(before.length ? { formerAddresses: before } : {}) };
}

/** The server's own rule (config/start-community.ts cleanStartCommunityUrl): https, a host, no user name or password, at most 300 characters, no spaces. */
function openableStartUrl(v: unknown): string | null {
    if (typeof v !== 'string') return null;
    const s = v.trim();
    if (!s || s.length > 300 || /\s/.test(s)) return null;
    let u: URL;
    try { u = new URL(s); } catch { return null; }
    if (u.protocol !== 'https:' || !u.hostname || u.username || u.password) return null;
    return s;
}

const CACHE_KEY = 'beanpool_node_profiles';
const FETCH_TIMEOUT_MS = 10_000;

/** One cache entry per node, whatever spelling of its address it was reached by. */
function cacheKey(url: string): string {
    return url.trim().replace(/\/+$/, '').toLowerCase();
}

/**
 * A member's own answer (GET /api/community/me): its `features` (W1, the node's own set), and who decides a removal, which
 * the answer says beside them, never in them (apps/server config/features-for.ts removalDeciderFor, slice J3), read as one
 * set, as "How this community works" reads it. Null when the answer says no features (an older node).
 */
export function readReaderFeatures(body: unknown): NodeFeatures | null {
    const features = shapeFeaturesOf(body && typeof body === 'object' ? (body as { features?: object; removalDecider?: unknown }) : null);
    return features ? readNodeProfile({ features })?.features ?? null : null;
}

/**
 * Read the profile out of an info answer, or null when the answer is not one.
 *
 * Only the exact string `global` makes a node global: anything else, including an answer that does
 * not say, is `local`. Only booleans are kept from `features`, beside `door`, `nearbyListings`' two numbers, NUMBER_KEYS and
 * LIST_KEYS' lists of ids.
 * The community's own addresses are kept as bare hosts (ownAddresses).
 */
export function readNodeProfile(body: unknown, now: Date = new Date()): NodeProfile | null {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    const b = body as {
        profile?: unknown; features?: unknown; startCommunityUrl?: unknown; language?: unknown; addresses?: unknown; primaryAddress?: unknown; formerAddresses?: unknown;
        recoveryCopies?: unknown; pollOther?: unknown; noHome?: unknown; formerExcludesLost?: unknown; ownNames?: unknown;
    };
    const features: NodeFeatures = {};
    // Said beside `features` by the node (routes/community.ts), kept among them here.
    if (b.pollOther === true) features.pollOther = true;
    if (b.features && typeof b.features === 'object') {
        const f = b.features as Record<string, unknown>;
        for (const key of FEATURE_KEYS) {
            if (typeof f[key] === 'boolean') features[key] = f[key] as boolean;
        }
        for (const key of NUMBER_KEYS) {
            if (typeof f[key] === 'number') features[key] = f[key] as number;
        }
        for (const key of LIST_KEYS) {
            const list = f[key];
            if (Array.isArray(list)) features[key] = list.filter((id): id is string => typeof id === 'string' && id.length > 0);
        }
        if (DOORS.includes(f.door as NodeDoor)) features.door = f.door as NodeDoor;
        // Who decides a removal (slice J3): one of the three rules, or nothing. A member's answer says it beside its features,
        // never in them; readReaderFeatures puts it here.
        if (f.removalDecider === 'automatic' || f.removalDecider === 'everyone' || f.removalDecider === 'jury') features.removalDecider = f.removalDecider;
        const n = f.nearbyListings as { radiusKm?: unknown; max?: unknown } | undefined;
        if (n && typeof n === 'object' && typeof n.radiusKm === 'number' && n.radiusKm > 0 && typeof n.max === 'number' && n.max > 0) {
            features.nearbyListings = { radiusKm: n.radiusKm, max: n.max };
        }
    }
    const startCommunityUrl = openableStartUrl(b.startCommunityUrl);
    const language = typeof b.language === 'string' ? normaliseLang(b.language) : null;
    return {
        profile: b.profile === 'global' ? 'global' : 'local', features, checkedAt: now.toISOString(),
        ...(startCommunityUrl ? { startCommunityUrl } : {}),
        ...(language ? { language } : {}),
        recoveryCopies: readRecoveryCopiesRule(b.recoveryCopies),
        ...ownAddresses(b.addresses, b.primaryAddress, b.formerAddresses),
        ownNames: readOwnNames(b.ownNames && typeof b.ownNames === 'object' ? b.ownNames as SaidAddresses : b),
        ...(b.noHome === true || saysNoHome(b) ? { noHome: true as const } : {}),
    };
}

async function readCache(): Promise<Record<string, NodeProfile>> {
    try {
        const raw = await AsyncStorage.getItem(CACHE_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
        return {};
    }
}

/**
 * How long a screen uses this phone's copy without asking the node again. The tab strip asks the node each time
 * the phone switches community ((tabs)/_layout.tsx), which keeps the copy current; a screen asks only when the
 * copy is missing or older than this, so opening a tab costs no request.
 */
export const NODE_PROFILE_FRESH_MS = 60 * 60 * 1000;

/** Whether a copy is recent enough to use without asking the node. */
export function nodeProfileIsFresh(profile: NodeProfile | null | undefined, nowMs: number = Date.now()): boolean {
    if (!profile) return false;
    const at = Date.parse(profile.checkedAt);
    return Number.isFinite(at) && nowMs - at >= 0 && nowMs - at < NODE_PROFILE_FRESH_MS;
}

/** What this phone last heard from `url`, or null if it never has. No network. */
export async function getCachedNodeProfile(url: string | null | undefined): Promise<NodeProfile | null> {
    if (!url) return null;
    const cached = (await readCache())[cacheKey(url)];
    if (!cached) return null;
    const profile = readNodeProfile(cached, new Date(cached.checkedAt || 0));
    // A copy an app from before the rule kept never heard it: unknown here, not the default a node's silence means.
    if (profile && !('recoveryCopies' in cached)) delete profile.recoveryCopies;
    // Said by the node, never worked out from the copy: the addresses kept leave out one no link can be (ownHosts).
    if (profile && cached.noHome !== true) delete profile.noHome;
    // Heard by this build, and it says nothing of its names, whole: none are worked out from the hosts kept, which may be a list
    // cut short. A copy an older build kept has no `ownNames`: its hosts are names it said, and only add doubt (community-homes.ts).
    if (profile && 'ownNames' in cached && !cached.ownNames) profile.ownNames = null;
    return profile;
}

const storedListeners = new Set<(url: string) => void>();

/**
 * Told each time a community's answer is kept on this phone, with its address as the cache keys it (lower case, no
 * trailing slash). For a screen that reads only the kept copy (Home: one request for the whole screen) to see a fresh
 * answer another screen asked for, as the tab strip does at each start. Returns the unsubscribe.
 */
export function onNodeProfileStored(listener: (url: string) => void): () => void {
    storedListeners.add(listener);
    return () => { storedListeners.delete(listener); };
}

async function remember(url: string, profile: NodeProfile): Promise<void> {
    try {
        const all = await readCache();
        all[cacheKey(url)] = profile;
        await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(all));
    } catch {
        // A cache that could not be written is asked again next time; nothing depends on it.
        return;
    }
    for (const listener of storedListeners) {
        try { listener(cacheKey(url)); } catch { /* a listener's own trouble is its own */ }
    }
}

/**
 * Ask `url` what it is, and remember the answer. Null when it could not be asked (no network, a
 * timeout, an error answer, or something that is not an info answer); the cache is left as it was.
 */
export async function fetchNodeProfile(
    url: string, fetchImpl: typeof fetch = fetch, timeoutMs: number = FETCH_TIMEOUT_MS,
): Promise<NodeProfile | null> {
    const base = url.trim().replace(/\/+$/, '');
    return readProfile(base, fetchImpl, timeoutMs);
}

async function readProfile(base: string, fetchImpl: typeof fetch, timeoutMs: number): Promise<NodeProfile | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetchImpl(`${base}/api/community/info`, {
            method: 'GET',
            headers: { Accept: 'application/json' },
            signal: controller.signal,
        });
        if (!res.ok) return null;
        const body = await res.json().catch(() => null);
        const profile = readNodeProfile(body);
        if (profile) await remember(base, profile);
        return profile;
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Whether this phone reads a node's members by key, never whole (utils/members-on-demand.ts): where it says
 * `membersOnDemand`, and where anyone can join in a minute (`openMembership`), since there the node refuses the whole
 * directory and everyone-who-changed with 403 `members_on_demand` (apps/server routes/community.ts refusedWholeDirectory)
 * whatever `membersOnDemand` says: the two are set one by one (review of #1999, NB3). One rule, for the sync and every
 * screen that lists people.
 */
export function membersByKey(features: NodeFeatures | null | undefined): boolean {
    return features?.membersOnDemand === true || features?.openMembership === true;
}

/**
 * A node that refused a whole read of its directory with 403 `members_on_demand` (members-on-demand.ts
 * isMembersOnDemandRefusal) reads members by key, whatever this phone's copy of its profile says: that copy is from
 * before the switch. The profile is asked again (one small read), so whatever changed with it is known too (listings by
 * area); a copy that still doesn't say so is marked, so no later sync asks for the directory whole. With no copy and no
 * answer nothing is written: the next sync asks for the profile before it reads anything. Never throws.
 */
export async function noteMembersOnDemand(url: string, fetchImpl: typeof fetch = fetch): Promise<void> {
    try {
        const fresh = await fetchNodeProfile(url, fetchImpl);
        if (membersByKey(fresh?.features)) return;
        const all = await readCache();
        const held = all[cacheKey(url)];
        if (!held || typeof held !== 'object') return;
        all[cacheKey(url)] = { ...held, features: { ...(held.features ?? {}), membersOnDemand: true } };
        await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(all));
    } catch {
        // Not written: the next whole read is refused the same way and noted then.
    }
}

/** Why the worldwide community can't be joined from here right now. */
export type GlobalDoorRefusal =
    /** No answer: offline, the node is down, or it timed out. */
    | 'unreachable'
    /** It answered, and it is not the worldwide community (a stale build must never open-join a local node). */
    | 'not_global'
    /** It is the worldwide community, and its door is shut (`features.openJoin` is not on). */
    | 'door_closed'
    /** It is the worldwide community in a private preview (`features.privatePreview`): only an owner's or admin's invite. */
    | 'private_preview';

export type GlobalDoorCheck = { ok: true; profile: NodeProfile } | { ok: false; reason: GlobalDoorRefusal };

/**
 * Whether `url` is the worldwide community with its door open, asked fresh (never from the cache:
 * the door is about to be used, so an old answer would only move the failure later). The welcome
 * screen asks the same question, with a shorter wait, before it offers the door at all
 * (utils/global-door-offer.ts).
 */
export async function checkGlobalDoor(
    url: string = GLOBAL_NODE_URL, fetchImpl: typeof fetch = fetch, timeoutMs?: number,
): Promise<GlobalDoorCheck> {
    const profile = await fetchNodeProfile(url, fetchImpl, timeoutMs);
    if (!profile) return { ok: false, reason: 'unreachable' };
    if (profile.profile !== 'global') return { ok: false, reason: 'not_global' };
    if (privatePreviewOn(profile.features)) return { ok: false, reason: 'private_preview' };
    if (profile.features.openJoin !== true) return { ok: false, reason: 'door_closed' };
    return { ok: true, profile };
}

/**
 * What the member reads for each refusal. Never a hard gate: invites always still work. word() keys: the door screen shows
 * them through t() (utils/open-door-words.ts).
 */
export const GLOBAL_DOOR_MESSAGES: Record<GlobalDoorRefusal, WordKey> = {
    unreachable: word("Can't reach the global community right now. Try again, or join with an invite."),
    not_global: word("The global community isn't available right now. You can still join a community with an invite."),
    door_closed: word("The global community isn't taking new members right now. You can still join a community with an invite."),
    // The node's own sentence (apps/server config/private-preview.ts), word for word.
    private_preview: word('This community is in a private preview. Ask its owner for an invite.'),
};

/** Whether this node is in a private preview (an invite from its owner or an admin is the only way in). */
export function privatePreviewOn(features: NodeFeatures | null | undefined): boolean {
    return features?.privatePreview === true;
}

/** Whether the event form may offer "Online": only when the node says it carries one (absent = off). */
/** Whether members may share a post outside this community (front doors S6): only where the node says so. */
export function shareOutsideOn(features: NodeFeatures | null | undefined): boolean {
    return features?.shareOutside === true;
}

/** Whether members here can chat with people in other communities: only where the node says so (absent = off). */
export function outsideMessagesOn(features: NodeFeatures | null | undefined): boolean {
    return features?.outsideMessages === true;
}

/** Whether a convenor here may invite someone from another community into a group's chat (absent = off). */
export function groupGuestsOn(features: NodeFeatures | null | undefined): boolean {
    return features?.groupGuests === true && features?.outsideMessages === true;
}

export function onlineEventsOn(features: NodeFeatures | null | undefined): boolean {
    return features?.onlineEvents === true;
}

/**
 * Whether the door offers the 12-words way in beside a sign-in. Only a node that says so outright: a node from before
 * the 12-words door says nothing, and its door stays exactly as it was (the sign-in alone).
 */
export function wordsDoorOn(features: NodeFeatures | null | undefined): boolean {
    return features?.wordsDoor === true;
}

/**
 * The reader's own feature set: the node's (`GET /api/community/info`), each switch as the reader's own (`features` on
 * `GET /api/community/me`) says where it says one. The reader's set decides (design §4, pick 6, as @beanpool/core
 * featureModeFor): a verified member on a node with Beans off reads Beans on while the rest stay in preview, and a
 * switch the reader's has off is off. `showcase` is always the node's. Signed out, or before the reader's is known, the
 * node's. Writes stay gated on the server whatever this says.
 */
export function effectiveFeatures(node: NodeFeatures | null | undefined, reader?: NodeFeatures | null): NodeFeatures {
    const out: NodeFeatures = { ...(node ?? {}) };
    if (!reader) return out;
    for (const key of FEATURE_KEYS) {
        if (key === 'showcase') continue;
        if (typeof reader[key] === 'boolean') out[key] = reader[key];
    }
    for (const key of NUMBER_KEYS) {
        if (typeof reader[key] === 'number') out[key] = reader[key];
    }
    for (const key of LIST_KEYS) {
        if (Array.isArray(reader[key])) out[key] = reader[key];
    }
    if (reader.door) out.door = reader.door;
    if (reader.removalDecider) out.removalDecider = reader.removalDecider;
    return out;
}

/**
 * How one switched-off feature shows to this reader (@beanpool/core featureModeFor): `live`, `read-only` (the node
 * has it, the reader not yet), `preview` (from the sample community, on a node whose `showcase` is on) or `hidden`.
 * The reader's set goes in as effectiveFeatures makes it, so a mode and the `effective` set never disagree: a reader's
 * answer that says nothing of a switch leaves the node's.
 */
export function showcaseMode(feature: ShowcaseFeature, node: NodeFeatures | null | undefined, reader?: NodeFeatures | null): FeatureMode {
    const readerSet = reader ? effectiveFeatures(node, reader) : undefined;
    return featureModeFor(feature, node as Record<string, unknown> | null | undefined, readerSet as Record<string, unknown> | undefined);
}

/** The tabs a node hides. Only a node that says outright that Beans are off hides any, and not one that previews them. */
export type HideableTab = 'projects' | 'ledger';

/**
 * Commons (the `projects` route) and Ledger are money: the pool, enterprises, crowdfunds, balances.
 * On a node with Beans off they would show a ledger that is 0 forever, so they are hidden, unless the node's
 * `showcase` is on: then both stay, and show Example Valley in preview (design §1 rows 3 and 6).
 *
 * Marty's decision (board, 24 Oct 18:52): On a Beans-off community where Decisions are on, the Commons tab
 * stays for Decide (formal Decisions) and Groups (chat groups only). The Ledger tab stays hidden.
 * The routes stay (a link to them still opens), only the tab strip changes.
 */
export function hiddenTabsFor(features: NodeFeatures | null | undefined): HideableTab[] {
    if (features?.showcase === true) return [];
    if (features?.beans === false) {
        return decisionsOn(features) ? ['ledger'] : ['projects', 'ledger'];
    }
    return [];
}

/** Whether this node's members trade in Beans. Unknown counts as yes: that is every node today. */
export function beansOn(features: NodeFeatures | null | undefined): boolean {
    return features?.beans !== false;
}

/**
 * Whether this node's members propose and vote on formal Decisions (Decide). Only a node that says outright it
 * doesn't has none: the worldwide community, where anyone may join with one sign-in, so one person with several
 * accounts could swing a vote. Unknown counts as yes, as every node before the switch allowed them. Polls are posts,
 * not Decisions, and are not this.
 */
export function decisionsOn(features: NodeFeatures | null | undefined): boolean {
    return features?.decisions !== false;
}

/**
 * Whether this node's members make invites (a code, a QR, an offline ticket). Only a node that says outright it
 * doesn't makes none: the worldwide community, whose open door is the only way in (one sign-in, one member), and which
 * refuses every invite. Unknown counts as yes, as every node before the switch took them. Joining ANOTHER community
 * with its own invite (a knock answered there) is that community's, and is not this.
 */
export function invitesOn(features: NodeFeatures | null | undefined): boolean {
    return features?.invites !== false;
}

/** What a poll card says on the worldwide community, above how its ballot works: a word() key, shown through t(). */
export const INFORMAL_POLL_NOTE = word('An informal poll; it decides nothing');

/**
 * Whether this node's polls are labelled informal: the worldwide community's are. Anyone may join it with a sign-in, so
 * one person with several accounts can tip a poll's count (FABLE-sec-global-abuse LOW-7), and nothing there is decided
 * by a vote (Decisions are off). Polls decide nothing anywhere; there each one says so. A node not known yet, or one
 * that doesn't say, is a local community, as every node before the profile was.
 */
export function pollsInformal(profile: NodeProfile | null | undefined): boolean {
    return profile?.profile === 'global';
}

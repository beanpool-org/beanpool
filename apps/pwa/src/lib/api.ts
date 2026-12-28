/**
 * API Client — Typed fetch wrappers for BeanPool Node APIs
 *
 * Base URL is same-origin (the PWA is served by the node).
 */
import type { CircleCard, CircleDemand, PhotoFocus, ShownFromLine, PinDays, TakeUpBody } from '@beanpool/core';
import { loadIdentity, type BeanPoolIdentity } from './identity';
import { crossOriginLanguageHeaders, languageHeaders } from './language';
import type { RepeatPattern, ScopedDecisionList, ScopedEffect, GroupEffect, TourRecord, CommunityCard, UnreadAnswer, JuryTurnout, ServedJury, WaitingVoucherRow } from '@beanpool/core';
import { POLL_NEXT_START_PATH, isPersonAccount, pollNextStartMs, readCommunityCard, readKnockForum, readKnockVia, signInsToRefresh, t, type DmLineDisclosure, type KnockForum, type KnockVia } from '@beanpool/core';
import { readGroupInvitations, type GroupInvitations } from '@beanpool/core';
import { PULSE_KNOWLEDGE_WITH, type EnterpriseRowFacts, type PulseKnowledgeCard } from '@beanpool/core';
import { readDeleteAnswer, type DeleteAnswer } from '@beanpool/core';
import { busyError, isBusyAnswer, isBusyError, waitBeforeRetry, unseenBellNotices, type BellNotice } from '@beanpool/core';
import { communityTagsOf, libraryTagOf, type CommunityTag, type LibraryLabel } from '@beanpool/core';
import { hexToBytes } from '@noble/hashes/utils.js';
import {
    buildBoundRequestHeaders,
    buildBoundWsParams,
    copyIdOf,
    buildInviteTicket,
    ed25519Signer,
    type Signer,
    signReEnroll,
    signStandingAuthorisation,
    signAddressCard,
    signRelayEnvelope,
    type AddressCard,
    type RelayEnvelope,
    type RelayEnvelopeFields,
    type StandingAsk,
    type BillView,
    type StandingAuthorisationFields,
    type StandingPeriodUnit,
    type StandingPhase,
    type StandingStartBody,
    audienceOf,
    onboardingEventKey,
    oncePerPersonVariant,
    type PublicCreatorChannel,
    type ChannelPlatform,
    type ChannelCategory,
    roundPointToArea,
} from '@beanpool/core';
import type { OwnDecisionVote } from './decision-own-vote';
import { wrapLng } from './listings-near';
import { NOTICES_SEEN_EVENT, type HomeAnswer, type HomeCommunity } from './home-cards';
import { ringProfileSaved } from './profile-saved';
import { refuseIfNodeTooOld } from './node-version-gate';
import { answerWait, isGatewayStatus, isReadMethod, NO_ANSWER_WORDS, READ_TIMEOUT_MS, writeSaid } from './no-answer';
import { isDmEncryptedNonce } from '@beanpool/core';
import { noteAnsweredLocked } from './group-chat-keys';
import { answerShowsLock } from './group-chat-lines';
import { GROUP_HOLD_EVENT_TEXT, readableLineTo } from './group-hold';
import { sharedFigure } from './shared-figure';
import { rememberLastPhoto } from './last-photo';
import type { HomeLayoutV2 } from './home-layout';
import type { MyEvent } from './event-extras';
export type { MyEvent };
import type { GroupSuccessionData, GroupSuccessionProposal } from './group-succession';
export type { GroupSuccessionData, GroupSuccessionProposal };

export type { PublicCreatorChannel, ChannelPlatform, ChannelCategory };

export function getNodeApiUrl(): string {
    const custom = (typeof localStorage !== 'undefined' ? localStorage.getItem('bp_node_url') : null) || ((import.meta as any).env?.VITE_BEANPOOL_NODE_URL as string);
    if (custom) return custom.trim().replace(/\/+$/, '');
    return ''; // Same-origin fallback
}

/** The address set on this browser (bp_node_url), not a build's VITE_BEANPOOL_NODE_URL: only this one can be reset here. */
export function getStoredNodeApiUrl(): string | null {
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('bp_node_url') : null;
    return stored && stored.trim() ? stored.trim().replace(/\/+$/, '') : null;
}

export function setNodeApiUrl(url: string | null): void {
    if (typeof localStorage === 'undefined') return;
    if (url && url.trim()) {
        const sanitized = url.trim().replace(/\/+$/, '');
        localStorage.setItem('bp_node_url', sanitized);
    } else {
        localStorage.removeItem('bp_node_url');
    }
}

export function getNodeWsUrl(path: string = '/ws'): string {
    const baseUrl = getNodeApiUrl();
    if (baseUrl) {
        const wsProto = baseUrl.startsWith('https:') ? 'wss:' : 'ws:';
        const host = baseUrl.replace(/^https?:\/\//, '');
        return `${wsProto}//${host}${path}`;
    }
    const loc = window.location;
    const proto = loc.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${loc.host}${path}`;
}

export async function testNodeConnection(url: string): Promise<{ ok: boolean; callsign?: string; latencyMs?: number; error?: string }> {
    const start = Date.now();
    try {
        const sanitized = url.trim().replace(/\/+$/, '');
        // A node not known to run 1.4.0 (below it, or its version unread) is refused here, with the gate's line (lib/node-version-gate.ts).
        await refuseIfNodeTooOld(sanitized);
        // No answer within the read limit, or a fetch that throws, is the one line (lib/no-answer.ts), never "Failed to fetch".
        const wait = answerWait('GET', undefined, READ_TIMEOUT_MS);
        try {
            const res = await wait.reach(fetch(`${sanitized}/api/community/info`, { cache: 'no-store', ...(wait.signal ? { signal: wait.signal } : {}) }));
            const latencyMs = Date.now() - start;
            if (!res.ok) {
                // A gateway's page in the node's place is no answer; any other status in the member's words, never "HTTP 502: Bad Gateway".
                return { ok: false, error: isGatewayStatus(res.status) ? t(NO_ANSWER_WORDS.line) : t('Request failed: {status}', { status: res.status }) };
            }
            const data = await wait.reach(res.json());
            return { ok: true, callsign: data.communityName || data.callsign || t('BeanPool Node'), latencyMs };
        } finally {
            wait.end();
        }
    } catch (e: any) {
        return { ok: false, error: e.message || t('Connection failed') };
    }
}

/**
 * The address of the node this web app talks to: the detached `bp_node_url` when one is set, else this page's own
 * origin (the node that served it). Every signature the web app makes names this address's host (request binding,
 * @beanpool/core request-signing.ts), the host the fetch actually reaches, so a node can't take what a member signed
 * for it to another community.
 */
export function nodeAddress(): string {
    return getNodeApiUrl() || (typeof window !== 'undefined' ? window.location.origin : '');
}

/**
 * The member key as core's builders take it. The web app signs nothing itself: every signature is made by one of
 * core's builders, over bytes it built (lib/signing-source-rule.test.ts). Either stored form of the key (the
 * browser's PKCS8 or a phone's raw seed) signs; core's ed25519-key reads both.
 */
function memberSigner(privateKeyHex: string): Signer {
    return ed25519Signer(hexToBytes(privateKeyHex));
}

/**
 * WebSocket connect auth (SRV-4). Signed query params for the `/ws` handshake, in format 2 (method WS, empty body,
 * `for=<host>&v=2`): the host is the one `wsUrl` reaches, so the token is good only at that node. The node gives the
 * full live feed only to a socket signed by a member; without this, only public doorbells arrive.
 * Returns a `&`-joinable fragment, or '' if no identity.
 */
export async function buildSignedWsParams(wsUrl: string): Promise<string> {
    const identity = await loadIdentity();
    if (!identity?.privateKey || !identity?.publicKey) return '';
    return buildBoundWsParams({ wsUrl, publicKeyHex: identity.publicKey, sign: memberSigner(identity.privateKey) });
}

/**
 * The signed-request headers for `method path` with `bodyString`, for the node this web app talks to, or for the one at
 * `base` (an origin) when a request goes to another.
 */
function signedHeaders(method: string, path: string, bodyString: string, privateKeyHex: string, publicKeyHex: string, base: string = nodeAddress()) {
    return buildBoundRequestHeaders({
        method, url: `${base}${path}`, body: bodyString, publicKeyHex, sign: memberSigner(privateKeyHex),
    });
}

/**
 * An offline invite ticket (`BP-` and the ticket, URL-safe base64 with no padding) for the community this web app
 * talks to, made with no connection. It names that community's host, so it joins only there.
 */
export async function buildOfflineInviteCode(
    inviterPublicKey: string, privateKeyHex: string, intendedFor?: string | null,
): Promise<string> {
    const ticket = await buildInviteTicket(nodeAddress(), inviterPublicKey, memberSigner(privateKeyHex), { intendedFor });
    return `BP-${ticket.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}

/**
 * A re-key ask's proof of possession (lib/web-rekey.ts, #1768): core's signReEnroll, `0xFF ‖ beanpool-re-enroll/2\nHOST\nCODE`,
 * for the node this web app talks to, signed by the key the ask wants bound.
 */
export async function signReEnrollAsk(code: string, privateKeyHex: string): Promise<{ signature: string; signedFor: string }> {
    const base = nodeAddress();
    const host = audienceOf(base);
    if (!host) throw new Error('Cannot sign a re-key ask: this page names no community');
    return { signature: await signReEnroll(base, code, memberSigner(privateKeyHex)), signedFor: host };
}

// Base request helper with auth. `leaving`: a readable chat line's last ask (lib/group-hold.ts readableLineTo).
// A READ with no answer (the fetch throws, past READ_TIMEOUT_MS, a gateway's page in the node's place) is thrown as one
// translated line marked `offline`, never the browser's own words or a wait without end (lib/no-answer.ts, B5 of the 23 Dec
// sweep). A WRITE's lost answer reaches its caller as it came, never "try again": the node may have done it.
export async function request<T>(method: string, path: string, body?: any, signal?: AbortSignal, leaving?: () => void): Promise<T> {
    const isRead = isReadMethod(method);
    // One ask, signed afresh each time (a signature carries its own nonce, so an ask is never sent twice as it was), with
    // its own wait (a read's time limit): the answer read, or the refusal the node made.
    const send = async (): Promise<{ answered: true; value: T } | { answered: false; refusal: Error }> => {
        const opts: RequestInit = {
            method,
            cache: 'no-cache',
            headers: {
                'Content-Type': 'application/json',
                // The member's language, so the node's sentences can come back in it (lib/language.ts; outside the signed bytes).
                ...languageHeaders(getNodeApiUrl()),
            } as Record<string, string>,
        };

        const bodyString = body ? JSON.stringify(body) : '';
        if (body) {
            opts.body = bodyString;
        }

        // Sign every request that has an identity available. Writes need it (X-1);
        // and under the node's read-auth enforcement (SRV-2/SRV-4) gated GETs do too.
        // GETs sign over an empty body, matching the server's `rawBody ?? ''`. Extra
        // signature headers on a public read are simply ignored by the server.
        const identity = await loadIdentity();
        if (identity && identity.privateKey) {
            try {
                // Replay-proof signature over the host, method, path, timestamp, nonce and body (format 2).
                // The path is signed without the query string, to match the server's ctx.path.
                Object.assign(opts.headers as Record<string, string>,
                    await signedHeaders(method, path, bodyString, identity.privateKey, identity.publicKey));
            } catch (e) {
                console.warn('[API] Could not sign request:', e);
            }
        }

        const baseUrl = getNodeApiUrl();
        if (baseUrl) await refuseIfNodeTooOld(baseUrl, signal);
        // A read's limit and no-answer line; a write gets the caller's own signal and every step as it came (lib/no-answer.ts).
        const wait = answerWait(method, signal, READ_TIMEOUT_MS);
        if (wait.signal) opts.signal = wait.signal;
        try {
            // Nothing is awaited between it and the request.
            leaving?.();
            const asked = fetch(`${baseUrl}${path}`, opts);
            const res = await wait.reach(asked);
            if (res.ok) return { answered: true, value: await wait.reach(res.json()) as T };
            return { answered: false, refusal: await wait.reach(refusalError(res, method)) };
        } finally {
            wait.end();
        }
    };

    const first = await send();
    if (first.answered) return first.value;
    const refusal = first.refusal;
    // A busy network's 429 (core busy-answer.ts): a READ is asked again once, after the wait it named; a second busy answer
    // is thrown as it is, never a loop. A write is never sent again by itself: no double post, no double payment.
    if (isRead && isBusyError(refusal)) {
        await waitBeforeRetry(refusal.retryAfterMs, signal);
        const again = await send();
        if (again.answered) return again.value;
        throw again.refusal;
    }
    throw refusal;
}

/**
 * A signed request as `request` makes it, with the node's answer handed back as it came, refusals included: for a caller
 * that reads a refusal's own fields (a 409's `current` and `roster`), the group chat keyring (lib/group-chat-keys.ts).
 * `signal` lets the caller give up on it (the tool copy's, at its answer limit); without one, nothing changes.
 */
export async function signedFetch(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
    const bodyString = body === undefined ? '' : JSON.stringify(body);
    const headers: Record<string, string> = { 'Content-Type': 'application/json', ...languageHeaders(getNodeApiUrl()) };
    const identity = await loadIdentity();
    if (identity && identity.privateKey) {
        Object.assign(headers, await signedHeaders(method, path, bodyString, identity.privateKey, identity.publicKey));
    }
    const baseUrl = getNodeApiUrl();
    if (baseUrl) await refuseIfNodeTooOld(baseUrl, signal);
    // A read's fetch that throws is said as no answer, as request() says it; a write's comes back as it came (lib/no-answer.ts).
    // The caller's own abort stays its own. No limit here: the callers keep their own.
    return answerWait(method, signal, null).reach(fetch(`${baseUrl}${path}`, {
        method, cache: 'no-cache', headers, ...(body === undefined ? {} : { body: bodyString }), ...(signal ? { signal } : {}),
    }));
}

/** How the group chat keyring reaches this node: signed as this browser's member. */
export const groupKeysNet = {
    get: (path: string) => signedFetch('GET', path),
    post: (path: string, body: unknown, signal?: AbortSignal) => signedFetch('POST', path, body, signal),
};

/** What `request` throws for an answer that isn't ok, to an ask made with `method` (a read or a write: lib/no-answer.ts). */
async function refusalError(res: Response, method: string): Promise<Error> {
    let unsaid = false;
    const err = await res.json().catch(() => { unsaid = true; return { error: res.statusText }; });
    // The network in front of the node is too busy (a 429 that is not the node's own JSON, such as Cloudflare's page): one
    // sentence in the member's language, code `busy`, never "Too Many Requests" (core busy-answer.ts; the phone says the same).
    // Still `unsaid` when no JSON came: a payment's words read that (lib/debts.ts payFailureWords).
    if (isBusyAnswer(res.status, unsaid ? undefined : err)) {
        const busy = busyError(res.headers?.get?.('Retry-After'));
        if (unsaid) (busy as Error & { unsaid?: boolean }).unsaid = true;
        return busy;
    }
    // A gateway's page in the node's place on a READ (a proxy's 502, 503 or 504, a tunnel's 52x, no JSON): the node gave no
    // answer, so its words are the no-answer line, marked `offline` (lib/no-answer.ts), never "Bad Gateway". Status and
    // `unsaid` stay. A WRITE's stays the refusal it was: the proxy may have passed it on and the node done it, so "try again"
    // would invite a second post or payment. Its status (500 or more) is what lib/debts.ts unansweredPayment and core
    // billAnswerLost read as "may have gone through".
    const gateway = isReadMethod(method) && unsaid && isGatewayStatus(res.status);
    const error = new Error(gateway ? t(NO_ANSWER_WORDS.line) : (err.message || err.error || t('Request failed: {status}', { status: res.status })));
    if (gateway) (error as Error & { offline?: boolean }).offline = true;
    // An answer without JSON (a proxy's page): its words are only the status text. A screen may say it in its own.
    if (unsaid) (error as Error & { unsaid?: boolean }).unsaid = true;
    // The status travels with the error: a screen that reads a 404 as "nothing there" (a decision with no jury,
    // isRouteMissing) needs to tell that apart from the node being down or refusing.
    (error as Error & { status?: number }).status = res.status;
    // So does the node's own code (a new account's limit, a moderation pause): a form shows those in place,
    // in the node's words (lib/node-refusal.ts).
    if (typeof err.code === 'string') (error as Error & { code?: string }).code = err.code;
    // And the member's own gift beside GIFT_WAITING / OFFER_FIRST / bill_gift_waiting, so the spending sheet is drawn from
    // the node's answer, never guessed (DESIGN-credit-unlock-offer-fable.md §2.7, §2.11; components/GiftCard.tsx).
    if (err.gift && typeof err.gift === 'object') (error as Error & { gift?: unknown }).gift = err.gift;
    // And the switch a 404 `feature_off` names: a bill's (`bills`) is never read as invites being off (lib/node-invites.ts).
    if (typeof err.feature === 'string') (error as Error & { feature?: string }).feature = err.feature;
    // And the number a limit refusal names (a place watch's `watch_limit`), for the screen's own sentence.
    if (typeof err.limit === 'number' && Number.isInteger(err.limit) && err.limit > 0) (error as Error & { limit?: number }).limit = err.limit;
    // And an existing vouch total for a member (`already_vouched`, `raise_not_above`), so a screen that took a raise for a first vouch shows the raise card.
    if (typeof err.prior === 'number' && Number.isInteger(err.prior) && err.prior > 0) (error as Error & { prior?: number }).prior = err.prior;
    // And the deal a refusal names (a deal already under way on the listing, `deal_open`), for the screen to open it.
    if (typeof err.transactionId === 'string') (error as Error & { transactionId?: string }).transactionId = err.transactionId;
    // And how many are left now beside `units_changed` (a take-up landed while the seller edited, DESIGN-per-item-price §2.5).
    if (typeof err.unitsLeft === 'number' && Number.isInteger(err.unitsLeft)) (error as Error & { unitsLeft?: number }).unitsLeft = err.unitsLeft;
    return error;
}

/** True when the node answered 404: nothing is there (a decision with no jury, say), not a failure worth showing anyone. */
export function isRouteMissing(e: unknown): boolean {
    return (e as { status?: number } | null)?.status === 404;
}

/** Helper to sign and send requests with a custom / ephemeral keypair. */
export async function signedRequestWithKey<T>(
    method: string,
    path: string,
    body: any,
    privateKeyHex: string,
    publicKeyHex: string,
): Promise<T> {
    const res = await signedFetchWithKey(method, path, body, privateKeyHex, publicKeyHex);
    if (!res.ok) {
        const err = await res.json().catch(() => ({ error: res.statusText }));
        throw new Error(err.error || t('Request failed: {status}', { status: res.status }));
    }
    return res.json();
}

/**
 * `signedRequestWithKey` without the reading: the Response as the node sent it, whatever its status. For a caller
 * that decides by the status, the answer's `code` and its headers (the open door's 409s and 429s, a `Retry-After`),
 * which the throwing helper folds into one message. `leaving`: a last check once the request is ready to go, after every
 * other wait; one that throws sends nothing.
 */
export async function signedFetchWithKey(
    method: string,
    path: string,
    body: any,
    privateKeyHex: string,
    publicKeyHex: string,
    signal?: AbortSignal,
    leaving?: () => Promise<void>,
): Promise<Response> {
    const opts: RequestInit = {
        method,
        cache: 'no-cache',
        ...(signal ? { signal } : {}),
        headers: {
            'Content-Type': 'application/json',
            // The member's language, as request() sends it (lib/language.ts): a refusal read from here comes back in it.
            ...languageHeaders(getNodeApiUrl()),
        } as Record<string, string>,
    };

    const bodyString = body ? JSON.stringify(body) : '';
    if (body) {
        opts.body = bodyString;
    }

    Object.assign(opts.headers as Record<string, string>,
        await signedHeaders(method, path, bodyString, privateKeyHex, publicKeyHex));

    const baseUrl = getNodeApiUrl();
    if (baseUrl) await refuseIfNodeTooOld(baseUrl, signal);
    // A read's fetch that throws is said as no answer, as request() says it; a write's comes back as it came (lib/no-answer.ts).
    // The caller's own abort stays its own. No limit here: the callers keep their own.
    await leaving?.();
    return answerWait(method, signal, null).reach(fetch(`${baseUrl}${path}`, opts));
}

function xorBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
    if (a.length !== b.length) {
        throw new Error(`XOR mismatch: lengths ${a.length} and ${b.length}`);
    }
    const out = new Uint8Array(a.length);
    for (let i = 0; i < a.length; i++) {
        out[i] = a[i] ^ b[i];
    }
    return out;
}

function bytesToHex(bytes: Uint8Array): string {
    return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

// ===================== COMMUNITY =====================

export interface CommunityInfo {
    memberCount: number;
    postCount: number;
    transactionCount: number;
    commonsBalance_c: number;
    /** What kind of node this is, and what it does (config/node-profile.ts). Absent on a node older than both. */
    profile?: 'local' | 'global';
    /**
     * `guestListingsOnly`: a visitor gets the listings and their rough area, not the people (G9a), so the web app shows
     * a key-less visitor the lobby (G9b). `beans`: false where there are no Beans (the global profile).
     * `exampleListings`: a nearly empty Market shows a few example cards (lib/example-listings.ts).
     * `privatePreview`: only the node's members, and people its owner or an admin invites, get in; a visitor reads nothing
     * (absent when off).
     */
    features?: {
        door?: string | null; invites?: boolean | null; knocks?: boolean | null;
        openJoin?: boolean; guestListingsOnly?: boolean; beans?: boolean; exampleListings?: boolean; wordsDoor?: boolean; privatePreview?: boolean;
        /** Formal Decisions (Decide). Absent (a node from before the switch): on. With Beans off it keeps the Commons tab (core hiddenTabsFor). */
        decisions?: boolean;
        /** This node carries online events (DESIGN-event-times §9). Absent (a node from before): the form offers no "Online". */
        onlineEvents?: boolean;
        inviteAsks?: boolean;
        /** Present only where the node keeps each member to the listings near their area (the worldwide community): the nearest `max` within `radiusKm`. */
        nearbyListings?: { radiusKm: number; max: number };
        /** An off feature is previewed from the sample community rather than hidden (lib/features.ts). Absent: hidden, as before. */
        showcase?: boolean;
        /**
         * Present, and true, only where no app reads the member directory whole (the worldwide community): people come
         * by search, by nearness and by key (lib/members-on-demand.ts).
         */
        membersOnDemand?: true;
        /** Present, and true, only where anyone can join in a minute (the worldwide community): the node refuses the whole
         *  directory and the whole invite tree, and an open group's roster to anyone outside it. Absent: as before. */
        openMembership?: true;
        /** Present, and true, only where members may share a post outside the community (front doors S6, lib/peek.ts):
         *  Share outside the community, and Settings' Shared outside. Absent (turned off, global, an older node): neither. */
        shareOutside?: true;
        /** Present, and true, only once this node takes up an Offer priced for each one (DESIGN-per-item-price-fable.md §6; core
         *  perItemOffered): the create and edit forms offer the unit Each only then. Absent (until every slice is merged, or an older node): not offered. */
        perItem?: true;
        /** Present, and true, only where a keeper can take up a member's Offer priced for each one for their enterprise in one
         *  tap (POST /api/treasury/:treasury/take-up; core enterpriseTakeUpOffered): the item page shows "Buy for {enterprise}"
         *  only then (stall slice 2). Absent (the global community, any of its four switches off, an older node): no such button. */
        enterpriseTakeUp?: true;
        /** Present, and true, only where a member can take up an Offer priced for each one and pay its seller in one tap (POST
         *  /api/marketplace/posts/pay-now; core payNowShown): the item page shows "Pay now" only then (stall slice 6). Absent
         *  (deals or Beans off, an older node): no such button. */
        payNow?: true;
        /** Present, and true, when this node accepts `yearly` (per year) and `per_kg` (per kilo) price units (core kgYearPriceUnitsOffered). */
        priceUnitsKgYear?: true;
        /** Present, and true, only where this community has a forum (core forumOn): the Chat tab's top is then Chats · Forum
         *  (pages/ChatTabPage.tsx, slice T0). Absent (its owners switched it off, or an older node): the tab as before. */
        forum?: true;
        /** Present, and true, only where this community takes bills (core billsOn): the invite page offers "Add a bill for
         *  them" (slice B3). Absent (the global community, or an older node): no bills. */
        bills?: true;
        /** What a member can star here, in the picker's order (core INTEREST_IDS, #3408): the Market's For You chips are drawn
         *  from it (core interestsShown). Absent (a node from before it): the 17 categories, as before. Never who starred what. */
        interestIds?: readonly string[];
    };
    /** Where Start a community's "how to run a node" leads (lib/features.ts startCommunityUrl). Absent: beanpool.org's. */
    startCommunityUrl?: string;
    /**
     * The worldwide community this node points its members to (the operator's GLOBAL_COMMUNITY_URL; Settings' "Global
     * community" row, lib/global-entry.ts). Absent: none named (switched off, or a node from before it), and no row.
     */
    globalCommunityUrl?: string;
    /** This community's own names, published (apps/server engine/own-addresses.ts). */
    addresses?: string[];
    /**
     * Where the community lives now: its live BeanPool name, else the first of `addresses`; null when it has none.
     * Absent on a node from before it (lib/former-address.ts).
     */
    primaryAddress?: string | null;
    /** The BeanPool names it had before, still accepted: the web app opened at one says it has moved. */
    formerAddresses?: string[];
    /** True: `formerAddresses` leaves out every name it lost (core community-homes.ts). Absent: a node from before it said so. */
    formerExcludesLost?: boolean;
    /**
     * The node's default language (design M5: an operator setting, global's English), one of core's LANGS. It applies to
     * a browser with no choice of its own and a language BeanPool doesn't write (lib/language.ts). Absent: English.
     */
    language?: string;
    /**
     * Where members' copies go (vault rethink VR2, apps/server config/recovery-copies.ts): BeanPool's key vault (the
     * default; this browser has no vault client, so its own copy stays on this server), this server, or nowhere. Absent:
     * a node from before the rule. Settings' sign-in line says `none` (components/SignInRecoveryLine.tsx).
     */
    recoveryCopies?: 'vault' | 'server' | 'none';
}

export interface Member {
    publicKey: string;
    callsign: string;
    joinedAt: string;
    invitedBy: string;
    inviteCode: string;
    homeNodeUrl?: string;   // for federation visitors: their home node URL
    avatarUrl?: string | null;
    profileUpdatedAt?: string | null;
    /** The last-active DAY (midnight UTC) the node serves to anyone but the member (server lastActiveForViewer); null if never. */
    lastActiveAt?: string | null;
    /**
     * members.earned_credit_c in hundredths: the granted-credit lane, a part of the credit line (engine trust.ts). Read only by
     * the Trusted sort, which only an owner or admin is offered (lib/member-sort.ts); never shown.
     */
    earnedCredit?: number;
}

/**
 * Report one onboarding step that only the browser can see — a screen drawn, a choice made,
 * a guide finished. The server counts everything else for itself.
 *
 * ONCE PER PERSON, per node — the browser's half of the same rule the phone keeps. A
 * refresh, a re-render or a tab reopened part way through a join used to add another tally
 * each time, which is how 20 people who joined came to be shown as 56 reaching step 3. The
 * node cannot deduplicate this: M2 gives its counter table no column that could tell those
 * reports apart, deliberately and permanently. So the browser remembers the one bit, in
 * localStorage, and it never leaves the browser.
 *
 * Marked only AFTER the report lands, so a failed request does not silently retire the
 * step for this person forever.
 *
 * Swallows every failure. Somebody joining a community must never meet an error or a stall
 * because a counter could not be incremented; a funnel that costs a signup has done more
 * damage than the missing number was ever worth. Callers do not await it either. A browser
 * with storage blocked throws on the read, lands in the catch, and reports nothing rather
 * than reporting every render — under-counting is recoverable, the 350% was not.
 */
export async function recordOnboardingEvent(event: string, variant = ''): Promise<void> {
    try {
        const identity = await loadIdentity();
        if (!identity?.publicKey) return;
        // Same-origin is the normal case, where getNodeApiUrl() is '': key by the origin
        // actually being talked to, so the flag still names one node rather than none.
        const node = getNodeApiUrl() || (typeof window !== 'undefined' ? window.location.origin : '');

        const alreadyCounted = onboardingEventKey(node, identity.publicKey, event);
        if (localStorage.getItem(alreadyCounted)) return;

        await request('POST', '/api/funnel-event', { event, variant: oncePerPersonVariant(variant) });
        localStorage.setItem(alreadyCounted, '1');
    } catch {
        // Deliberately silent — this runs on the join path.
    }
}

export async function getCommunityInfo(): Promise<CommunityInfo> {
    return request('GET', '/api/community/info');
}

/**
 * Whether this node has no owner yet: its GET /api/local/claim (apps/server routes/node-claim.ts) answers `unclaimed: true`.
 * Any other answer (an owner, a standby), a failure, or a node too old to say is false, and the page stays as it was.
 */
export async function nodeHasNoOwner(): Promise<boolean> {
    try {
        const body = await request<{ unclaimed?: unknown } | null>('GET', '/api/local/claim');
        return body?.unclaimed === true;
    } catch {
        return false;
    }
}

/**
 * This community's public card (front doors S15, the node's GET /api/community/card): what a stranger at its address
 * reads. Null from a node too old to have one, or an answer that isn't one (core readCommunityCard).
 */
export async function getCommunityCard(): Promise<CommunityCard | null> {
    return readCommunityCard(await request('GET', '/api/community/card'));
}

/**
 * One community in the global community's list by its address's host (`?ask=<host>`, front doors S15), or null where the
 * list has none at that host. The global node's GET /api/global/communities?host=.
 */
export async function getListedCommunityByHost(host: string): Promise<HomeCommunity | null> {
    const body = await request<{ communities?: unknown }>('GET', `/api/global/communities?host=${encodeURIComponent(host)}&limit=1`);
    const row = Array.isArray(body?.communities) ? body.communities[0] as Record<string, unknown> | undefined : undefined;
    if (!row || typeof row.key !== 'string') return null;
    return {
        key: row.key,
        name: typeof row.name === 'string' ? row.name : null,
        url: typeof row.url === 'string' ? row.url : null,
        memberCount: typeof row.memberCount === 'number' ? row.memberCount : null,
        distanceKm: null,
        // What its directory push promised (mothership A3); core communityPromiseLines checks the shapes when they are shown.
        ...(row.promise !== undefined ? { promise: row.promise } : {}),
        acceptingKnocks: typeof row.acceptingKnocks === 'boolean' ? row.acceptingKnocks : null,
        closingOn: typeof row.closingOn === 'string' ? row.closingOn : null,
    };
}

/** The community's people, whole: by the one rule the node reads (core isPersonAccount), as the phone keeps its copy, so the
 *  web never lists the system account or a wallet with Message and + Add (re-walk of 26 Dec 2026, row 8). */
export async function getMembers(): Promise<Member[]> {
    const rows: Member[] = await request('GET', '/api/community/members');
    return Array.isArray(rows) ? rows.filter(m => isPersonAccount(m?.publicKey)) : rows;
}

/** One of a new account's daily limits, over a rolling 24 hours. `resetsAt`: when the oldest use leaves the window. */
export interface NewAccountLimit {
    limit: number;
    used: number;
    /** Absent from a node older than this field (#1133 sent only limit/used/resetsAt): work it out from those. */
    remaining?: number;
    resetsAt: string | null;
}

/** The signed member's own standing here (GET /api/community/me): the new-account limits and any moderation pause. */
export interface CommunityStanding {
    publicKey: string;
    probation: {
        onProbation: boolean;
        exemptBecause: 'off' | 'role' | null;
        ageEndsAt: string | null;
        keptPosts: number;
        keptPostsNeeded: number;
        limits: { posts: NewAccountLimit; photos: NewAccountLimit; new_dm_recipients: NewAccountLimit };
        /** The rule as data: the limits end once the first `hours` are over AND `keptPosts` posts have stayed up. */
        endsWhen?: { hours: number; keptPosts: number };
        /**
         * Which rules: `words` for a member who came in with 12 words and has added no sign-in (they have one way back,
         * and a sign-in can be added), else `ordinary`. Absent on a node from before the 12-words door.
         */
        rules?: 'words' | 'ordinary';
    };
    mute: { muted: boolean; until: string | null };
    /** The member's own coarse area (0.1°), or null when they have set none. Absent on a node from before it. */
    area?: { lat: number; lng: number; updatedAt?: string | null } | null;
    /** The reader's own effective features (lib/features.ts): today the node's. Absent on a node from before it. */
    features?: Record<string, unknown>;
    /** Who decides a removal, to a member only, beside `features` (server config/features-for.ts): read through core shapeFeaturesOf. */
    removalDecider?: 'automatic' | 'everyone' | 'jury';
}

/** The signer's own standing: members only, and only ever their own (the node reads the signature, not a parameter). */
export async function getCommunityMe(): Promise<CommunityStanding> {
    return request('GET', '/api/community/me');
}

/**
 * A moderation notice the node kept for the signed member (GET /api/notices): what its live alert said (a post hidden,
 * back, removed or cleared; a report's outcome; a pause and its lift), so the web app, which has no push, shows it the
 * next time it opens. Never names who acted or who reported.
 */
export interface KeptNotice {
    id: string;
    title: string;
    body: string;
    severity: string;
    /** The notice's own data: its kind, the post. */
    data: Record<string, unknown>;
    createdAt: string;
    seenAt: string | null;
}

/**
 * The tags members of this community typed that the Tags field offers (GET /api/free-tags, slice F3), held to the rule by
 * core's communityTagsOf. None when it can't be had (offline, a visitor, a node older than the route): never an error.
 */
export async function getCommunityTags(): Promise<CommunityTag[]> {
    try {
        return communityTagsOf(await request<unknown>('GET', '/api/free-tags'));
    } catch {
        return [];
    }
}

/**
 * The library tag a typed word is exactly the label of in one of the 25 languages, and that language, as the node knows
 * them (GET /api/free-tags?q=, slice F5), read by core's libraryTagOf; the phone's utils/community-tags.ts asks the same.
 * Null when the node names none (an F3 node answers its tag list, which names none). A failed ask REJECTS (offline, a
 * refusal, a node without the route): the picker keeps only an answer, so a word asked during a network blip is asked again
 * the next time the field rests on it, and meanwhile the field adds the word as the member's own, as before.
 */
export async function getLibraryTagFor(text: string): Promise<LibraryLabel | null> {
    return libraryTagOf(await request<unknown>('GET', `/api/free-tags?q=${encodeURIComponent(text)}`));
}

/** The signer's own notices they have not marked seen, oldest first. A node older than the route answers 404. */
export async function getUnseenNotices(): Promise<KeptNotice[]> {
    const res = await request<{ notices?: KeptNotice[] }>('GET', '/api/notices?unseen=1');
    return Array.isArray(res?.notices) ? res.notices : [];
}

/** The bell: the signer's own push notices not yet opened, newest first (GET /api/notices/push?unseen=1). */
export async function getBellNotices(): Promise<BellNotice[]> {
    return unseenBellNotices(await request<{ notices?: unknown[] }>('GET', '/api/notices/push?unseen=1'));
}

/**
 * One push's details, read after a click on its notification (web push W2): what the sender wrote and where it lands; reading
 * it takes it off the bell, as the phone's tap does. Null for an id not in the node's shape, or one it no longer has (7 days).
 */
export async function getPushNoticeDetails(id: string): Promise<{ id: string; kind: string; title: string; body: string; data: unknown } | null> {
    if (!/^[0-9a-f]{32}$/.test(id)) return null;
    return request<{ id: string; kind: string; title: string; body: string; data: unknown }>('GET', `/api/notices/push/${id}`).catch(() => null);
}

/** Takes these of the signer's own notices off the bell (a tap on the row, or its ✕); the node ignores an id that is not theirs. */
export async function markBellNoticesSeen(ids: string[]): Promise<number> {
    const answer = await request<{ marked?: number }>('POST', '/api/notices/push/seen', { ids });
    return typeof answer?.marked === 'number' ? answer.marked : 0;
}

/** "Clear all": every one of the signer's own notices off the bell, in one request (the node marks only the signer's). */
export async function clearAllBellNotices(): Promise<number> {
    const answer = await request<{ marked?: number }>('POST', '/api/notices/push/seen', { all: true });
    return typeof answer?.marked === 'number' ? answer.marked : 0;
}

/**
 * Marks the signer's own notices seen; the node ignores an id that is not theirs. Once it has, the page hears
 * NOTICES_SEEN_EVENT, so Home's "From your community" goes as the member puts an alert away (lib/home-cards.ts).
 */
export async function markNoticesSeen(ids: string[]): Promise<{ success: boolean; marked: number }> {
    const answer = await request<{ success: boolean; marked: number }>('POST', '/api/notices/seen', { ids });
    try { window.dispatchEvent(new Event(NOTICES_SEEN_EVENT)); } catch { /* no window: nothing listens */ }
    return answer;
}

export async function registerMember(publicKey: string, callsign: string): Promise<{ success: boolean; member: Member }> {
    return request('POST', '/api/community/register', { publicKey, callsign });
}

// ===================== INVITES =====================

export interface InviteCode {
    code: string;
    createdBy: string;
    createdAt: string;
    usedBy: string | null;
    usedAt: string | null;
    intendedFor?: string;
    vouchAmount?: number | null;
    /** What the node tells the maker of an invite (GET /api/invite/mine): the names-list entry it is bound to, the budget it promises, when it lapses. */
    namesEntryId?: string | null;
    voucherLevel?: number | null;
    expiresAt?: string | null;
    forKnock?: boolean;
    usedByCallsign?: string | null;
    /** The bill that went with it (slice B3): what for and how many Beans. */
    bill?: { whatFor: string; amount_c: number } | null;
}

/**
 * `bill`: a bill the invite carries (DESIGN-getting-paid-fable.md §4.5, slice B3), its own id made by this page so a second
 * tap after a lost answer is the same bill. A refused bill throws with the node's words and code (bill_…, bills_…).
 */
export async function generateInvite(
    publicKey: string,
    intendedFor?: string,
    vouchAmount?: number,
    bill?: { id: string; whatFor: string; amount_c: number } | null,
): Promise<{ success: boolean; invite: InviteCode }> {
    return request('POST', '/api/invite/generate', {
        publicKey,
        intendedFor: intendedFor || undefined,
        ...(vouchAmount !== undefined ? { vouchAmount } : {}),
        ...(bill ? { bill } : {}),
    });
}

export interface InviteCheck { valid: boolean; reason?: string; inviterCallsign?: string | null; communityName?: string | null }
// Read-only pre-flight (never consumes). Returns null when unknown (older node,
// network error) — callers fail open and let redeem give the definitive answer.
// An offline ticket goes with its `BP-`: the node reads a code as a ticket only by
// it (engine/members.ts checkInvite). The redeem is the one that sends it without.
export async function checkInvite(code: string): Promise<InviteCheck | null> {
    try {
        const data: any = await request('GET', `/api/invite/check?code=${encodeURIComponent(code)}`);
        return typeof data?.valid === 'boolean' ? (data as InviteCheck) : null;
    } catch (e) {
        // A community whose invites are off (the global one, 404 `feature_off`): the code is some other community's, and the
        // join box says so (WelcomePage handleCreate) instead of sending a redeem this community can only refuse.
        if ((e as { code?: unknown })?.code === 'feature_off') return { valid: false, reason: 'invites_off' };
        return null;
    }
}

/**
 * The key a redeem names. The node registers no key a redeem isn't signed by (apps/server/src/routes/community.ts
 * requireRedeemSignature), and the web invite join saves its new key only once the node has taken the invite
 * (WelcomePage handleCreate), so every caller passes the key it names; `request` would sign with the saved identity, if any.
 */
export type RedeemSigner = { publicKey: string; privateKey: string };

async function redeemRequest<T>(path: string, body: Record<string, string>, signWith?: RedeemSigner): Promise<T> {
    if (!signWith) return request('POST', path, body);
    const res = await signedFetchWithKey('POST', path, body, signWith.privateKey, signWith.publicKey);
    if (!res.ok) throw await refusalError(res, 'POST');
    return res.json();
}

/**
 * A redeem's answer: the member's card (routes/community.ts redeemedCard), with the name the node kept, which may not be
 * the one sent (cut to 20, or numbered past another member's). `alreadyMember`: the key was a member before this redeem.
 */
export type RedeemAnswer = { success: boolean; member: Member; alreadyMember?: boolean };

export async function redeemInvite(code: string, publicKey: string, callsign: string, signWith?: RedeemSigner): Promise<RedeemAnswer> {
    return redeemRequest('/api/invite/redeem', { code, publicKey, callsign }, signWith);
}

export async function redeemOfflineTicket(ticketB64: string, publicKey: string, callsign: string, signWith?: RedeemSigner): Promise<RedeemAnswer> {
    return redeemRequest('/api/invite/redeem-offline', { ticketB64, publicKey, callsign }, signWith);
}

export async function getInviteTree(root?: string): Promise<any[]> {
    return request('GET', root ? `/api/invite/tree?root=${encodeURIComponent(root)}` : '/api/invite/tree');
}

export interface AppStoreVersions {
    android?: string | null;
    ios?: string | null;
    checkedAt?: string | null;
}

export interface CommunityHealth {
    nodeName?: string;
    version?: string;
    minAppVersion?: string;
    minAppVersionFrom?: string | null;
    appVersions?: AppStoreVersions;
    [key: string]: unknown;
}

export async function getCommunityHealth(): Promise<CommunityHealth> {
    return request('GET', '/api/community/health');
}

/**
 * This community's answer to the key's own membership probe. `standing`, to a member: 'suspended' while their account is
 * suspended or paused (still a member; this community refuses their lines to other communities and a new chat), else 'member'.
 */
export async function checkMembership(publicKey: string): Promise<{ isMember: boolean; callsign: string | null; standing?: 'member' | 'suspended' }> {
    return request('GET', `/api/community/membership/${encodeURIComponent(publicKey)}`);
}

/**
 * GET /api/community/membership/<key> at `community` (an origin, any community, not only the one this web app talks to),
 * signed by the key this browser keeps when it is that key, for that community's host: a community answers the probe
 * only to the key it asks about (multi-community review F3). Any other key goes unsigned, and is refused.
 */
export async function fetchMembershipAt(community: string, publicKey: string, signal?: AbortSignal): Promise<Response> {
    const path = `/api/community/membership/${encodeURIComponent(publicKey)}`;
    const headers: Record<string, string> = { Accept: 'application/json' };
    await refuseIfNodeTooOld(community, signal);
    const identity = await loadIdentity();
    if (identity?.privateKey && identity.publicKey === publicKey) {
        Object.assign(headers, await signedHeaders('GET', path, '', identity.privateKey, identity.publicKey, community));
    }
    return fetch(`${community}${path}`, { headers, cache: 'no-store', ...(signal ? { signal } : {}) });
}

/**
 * A request signed by this browser's key to the community at `community` (an origin, any community, not only the one
 * this web app talks to), for the key's own business there: a pending "ask to join" (lib/knock.ts), the browser it asked
 * to be told on (lib/web-push.ts), the member's note for the worldwide forum (lib/forum-label.ts). Signed for that host
 * only, with the member's language (each of those routes allows it from any origin: lib/language.ts
 * crossOriginLanguageHeaders), so a refusal comes back in it. The caller keeps its own timeout and reads the Response; a
 * POST or DELETE carries `bodyString` as JSON.
 */
export async function signedFetchAt(
    method: 'GET' | 'POST' | 'DELETE', community: string, path: string, bodyString: string, identity: BeanPoolIdentity,
): Promise<Response> {
    await refuseIfNodeTooOld(community);
    const signed = await signedHeaders(method, path, bodyString, identity.privateKey, identity.publicKey, community);
    const asked = fetch(`${community}${path}`, method === 'GET'
        ? { method, headers: { ...crossOriginLanguageHeaders(), ...signed }, cache: 'no-cache' }
        : { method, headers: { 'Content-Type': 'application/json', ...crossOriginLanguageHeaders(), ...signed }, body: bodyString });
    return method === 'GET' ? asked : writeSaid(asked);
}

/**
 * signedFetchAt's POST or DELETE, sent and never waited for: resolves once it is on its way (the version known, the signature
 * made, both here), with keepalive, so a reload or a closed tab right after doesn't cut it. Its answer is read by nobody: for
 * a request whose outcome changes nothing in this browser (web push W2: the community the web app moves away from lets go
 * of this browser). Throws only before sending (a server not known to be new enough, a key that can't sign).
 */
export async function sendSignedAt(method: 'POST' | 'DELETE', community: string, path: string, bodyString: string, identity: BeanPoolIdentity): Promise<void> {
    await refuseIfNodeTooOld(community);
    const signed = await signedHeaders(method, path, bodyString, identity.privateKey, identity.publicKey, community);
    void fetch(`${community}${path}`, { method, headers: { 'Content-Type': 'application/json', ...crossOriginLanguageHeaders(), ...signed }, body: bodyString, keepalive: true }).catch(() => null);
}

/**
 * A request for the member's own copy on the global community (lib/show-on-global.ts), to global or to their community. What
 * the phone sends and nothing more: the signature's headers and a JSON type. No cookie, no `Referer`, no shared cache, and not
 * the browser's own language: left alone it adds `Accept-Language` by itself. A browser's `Origin` can't be left off a cross-origin
 * call, and global reads nothing from it (apps/server copy-cors.ts).
 */
export async function signedCopyFetch(
    method: 'GET' | 'POST' | 'DELETE', community: string, path: string, body: unknown, identity: BeanPoolIdentity, signal?: AbortSignal,
): Promise<Response> {
    const bodyString = body === undefined ? '' : JSON.stringify(body);
    await refuseIfNodeTooOld(community, signal);
    const signed = await signedHeaders(method, path, bodyString, identity.privateKey, identity.publicKey, community);
    const asked = fetch(`${community}${path}`, {
        method, headers: { 'Content-Type': 'application/json', 'Accept-Language': 'en', ...signed }, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
        ...(body === undefined ? {} : { body: bodyString }), ...(signal ? { signal } : {}),
    });
    return method === 'GET' ? asked : writeSaid(asked, signal);
}

/**
 * A request for the member's own mail between communities at their community `community` (lib/outside-mail.ts: GET
 * /api/mail, POST /api/mail/send and /api/mail/confirm; lib/guest-chat-live.ts, a group's guests): the community this web
 * app talks to (outside-mail.ts standingNow), signed by `identity` for that host, with the member's language as request()
 * sends it (lib/language.ts languageHeaders), so the community's refusal comes back in it. Every one carries the round's
 * `signal`, so its deadline ends a stalled request and the round with it.
 */
export async function signedMailFetch(
    method: 'GET' | 'POST' | 'DELETE', community: string, path: string, body: unknown, identity: BeanPoolIdentity, signal?: AbortSignal,
): Promise<Response> {
    const bodyString = body === undefined ? '' : JSON.stringify(body);
    await refuseIfNodeTooOld(community, signal);
    const signed = await signedHeaders(method, path, bodyString, identity.privateKey, identity.publicKey, community);
    const asked = fetch(`${community}${path}`, {
        method, headers: { 'Content-Type': 'application/json', ...languageHeaders(community), ...signed }, cache: 'no-store',
        ...(body === undefined ? {} : { body: bodyString }), ...(signal ? { signal } : {}),
    });
    return method === 'GET' ? asked : writeSaid(asked, signal);
}

/** The member's address card, signed in this browser by core's builder under its own tag (core outside-chat.ts). */
export function signAddressCardFor(fields: { key: string; home: string; name: string }, identity: BeanPoolIdentity): Promise<AddressCard> {
    return signAddressCard(fields, memberSigner(identity.privateKey));
}

/** An item's relay envelope, signed in this browser by core's builder under its own tag (core relay-envelope.ts). */
export function signRelayEnvelopeFor(fields: RelayEnvelopeFields, identity: BeanPoolIdentity): Promise<RelayEnvelope> {
    return signRelayEnvelope(fields, memberSigner(identity.privateKey));
}

/** Core's id for this key's copy of a listing (request-signing.ts copyIdOf): a phone on the same account works out the same one. */
export function copyIdFor(homeId: string, generation: number, identity: BeanPoolIdentity): Promise<string> {
    return copyIdOf(homeId, generation, memberSigner(identity.privateKey));
}

/** The member's copy on the global community follows, if there is one. Loaded when used; a miss is caught up by the next tend. */
function onGlobalCopy(run: (copy: typeof import('./show-on-global'), identity: BeanPoolIdentity) => Promise<unknown>): void {
    void loadIdentity().then(async (identity) => {
        if (identity?.privateKey) await run(await import('./show-on-global'), identity);
    }).catch(() => {});
}

export async function getMyInvites(publicKey: string): Promise<{ invites: InviteCode[] }> {
    return request('GET', `/api/invite/mine/${encodeURIComponent(publicKey)}`);
}

/**
 * Revoke one of this member's unused invites (invites-vouching I2: DELETE /api/invite/:code, signed; the maker, or an owner
 * for anyone's). A vouch it held comes back to the budget. Refusals throw with the node's sentence and code: 409
 * `invite_used`, 404 `no_invite` (the community holds no such unused code of theirs).
 */
export async function revokeInvite(code: string): Promise<{ revoked: number; returned: number; promiseEnded: boolean }> {
    return request('DELETE', `/api/invite/${encodeURIComponent(code)}`);
}

// ===================== WANTS TO JOIN (front doors S2: the phone's utils/knock-inbox.ts) =====================

/**
 * "Wants to join": the requests to join the community this web app talks to, and their answers (design §3.3, §5.8; the
 * server is apps/server/src/routes/knocks.ts, G6). Any member may answer where members invite: tiers gate nothing.
 *
 *   GET  /api/join/knocks?limit&offset       → { knocks: [{ id, pubkey, callsign, message, avatar, fromNode, createdAt }], total }
 *   POST /api/join/knocks/:id/approve        → { knock: { id, status: 'approved' }, invite: { code, expiresAt } }
 *   POST /api/join/knocks/:id/decline        → { knock: { id, status: 'declined' } }
 *
 * "Invite" is an ordinary invite, made by the member who answers, that admits the applicant's key and no other; their app
 * finds it by itself. "Not now" tells them nothing beyond "no answer yet". Both signed by the member, at their own community.
 */
export const JOIN_REQUESTS_PATH = '/api/join/knocks';
export const JOIN_REQUESTS_PAGE = 20;

export interface JoinRequest {
    id: string;
    /** The applicant's key: the one the invite will admit. */
    pubkey: string;
    callsign: string;
    message: string;
    avatar: string | null;
    /** Where their app says it came from (`global.beanpool.org`); not checked by anyone. */
    fromNode: string | null;
    createdAt: string;
    /** The listing shared outside it came after and who shared it (shared-listing door A3), or null. */
    via: KnockVia | null;
    /** Up to three of their posts on the worldwide forum, each with its proof (forums F11), or null. */
    forum: KnockForum | null;
}

export type JoinRequestsResult =
    | { ok: true; knocks: JoinRequest[]; total: number }
    /** No section: this community takes no requests (404), or this key isn't a member who can answer them (401, 403). */
    | { ok: false; kind: 'hidden' }
    /** The community's words, or null when it couldn't be reached or sent none: the screen says so in its own. */
    | { ok: false; kind: 'error'; message: string | null };

export type JoinRequestAnswer =
    | { ok: true; status: 'approved' | 'declined' }
    /** The node said no (already answered, lapsed, …), in its words, or null when it couldn't be reached. Read the list again. */
    | { ok: false; message: string | null };

function readJoinRequest(raw: unknown): JoinRequest | null {
    if (!raw || typeof raw !== 'object') return null;
    const k = raw as Record<string, unknown>;
    if (typeof k.id !== 'string' || typeof k.pubkey !== 'string' || typeof k.callsign !== 'string' || typeof k.message !== 'string') return null;
    return {
        id: k.id,
        pubkey: k.pubkey,
        callsign: k.callsign,
        message: k.message,
        avatar: typeof k.avatar === 'string' && k.avatar ? k.avatar : null,
        fromNode: typeof k.fromNode === 'string' && k.fromNode ? k.fromNode : null,
        createdAt: typeof k.createdAt === 'string' ? k.createdAt : '',
        via: readKnockVia(k.via),
        forum: readKnockForum(k.forum),
    };
}

async function joinRequestRefusal(res: Response): Promise<string | null> {
    const body = await res.json().catch(() => null) as { error?: unknown } | null;
    return typeof body?.error === 'string' && body.error.trim() ? body.error : null;
}

/** The open requests on this community, newest first, signed by this browser's member. */
export async function getJoinRequests(offset: number = 0): Promise<JoinRequestsResult> {
    try {
        const res = await signedFetch('GET', `${JOIN_REQUESTS_PATH}?limit=${JOIN_REQUESTS_PAGE}&offset=${Math.max(0, Math.floor(offset))}`);
        if (res.status === 404 || res.status === 401 || res.status === 403) return { ok: false, kind: 'hidden' };
        if (!res.ok) return { ok: false, kind: 'error', message: await joinRequestRefusal(res) };
        const body = await res.json().catch(() => null) as { knocks?: unknown; total?: unknown } | null;
        if (!body || !Array.isArray(body.knocks)) return { ok: false, kind: 'error', message: null };
        const knocks = body.knocks.map(readJoinRequest).filter((k): k is JoinRequest => k !== null);
        const total = typeof body.total === 'number' && Number.isFinite(body.total) ? body.total : knocks.length;
        return { ok: true, knocks, total };
    } catch {
        return { ok: false, kind: 'error', message: null };
    }
}

/** "Invite" (`approve`: the node makes an invite for the applicant's key, from this member) or "Not now" (`decline`). */
export async function answerJoinRequest(id: string, verb: 'approve' | 'decline', vouchAmount?: number): Promise<JoinRequestAnswer> {
    try {
        const payload = verb === 'approve' && vouchAmount !== undefined ? { vouchAmount } : {};
        const res = await signedFetch('POST', `${JOIN_REQUESTS_PATH}/${encodeURIComponent(id)}/${verb}`, payload);
        if (!res.ok) return { ok: false, message: await joinRequestRefusal(res) };
        const body = await res.json().catch(() => null) as { knock?: { status?: unknown } } | null;
        const status = body?.knock?.status;
        return status === 'approved' || status === 'declined' ? { ok: true, status } : { ok: true, status: verb === 'approve' ? 'approved' : 'declined' };
    } catch {
        return { ok: false, message: null };
    }
}

// ===================== VOUCHERS =====================

export interface MyVouching {
    voucher: boolean;
    budget?: {
        left: number;
        held: number;
        heldInvites: number;
        vouched: number;
        peopleVouched: number;
        level: number;
    };
    source?: 'role' | 'entry';
    history?: VoucherHistoryLine[];
    /** An owner vouches with no budget limit (Marty, 9 Nov): show "No limit", never left or level; 200 and 500 too. */
    noLimit?: boolean;
    presets: number[];
    vouchMax: number;
    budgetMax: number;
    vouchedBy: { memberPubkey: string; callsign: string; amount_c: number; at: string }[];
    /**
     * Ask for more (credit on the People list C3): the node's word on whether this voucher may ask and when they asked, null
     * for an owner and for a member who is not a voucher. Read from the node each time, never worked out here.
     */
    ask?: { askedAt: string | null; lastAskedAt: string | null; askAgainAt: string | null; blocked: 'paused' | 'frozen' | null } | null;
}

export interface VoucherHistoryLine {
    kind: string;
    amount_c: number;
    actor: string;
    actorCallsign: string | null;
    at: string;
    for?: 'invite' | 'profile';
    inviteMadeAt?: string | null;
    outcome?: 'held' | 'vouched' | 'back';
    why?: 'expired' | 'stopped' | 'not_landed';
    person?: { memberPubkey: string; callsign: string } | null;
}

export interface VoucherSummary {
    memberPubkey: string;
    callsign: string;
    source: 'role' | 'entry' | null;
    entryId: string | null;
    madeBy: string | null;
    madeByCallsign: string;
    madeAt: string | null;
    stoppedAt: string | null;
    stopReason: string | null;
    /** An owner vouches with no budget limit (Marty, 9 Nov): show "No limit" and no set-to, never left or level. */
    noLimit?: boolean;
    left: number;
    held: number;
    heldInvites: number;
    vouched: number;
    peopleVouched: number;
    level: number;
    belowZero: number;
    writtenOff: number;
    /** What their vouches that landed in the last 30 days add up to, in hundredths: the card's headline (invites-vouching I4). */
    vouchedLast30Days?: number;
    passedOn: { amount_c: number; people: number };
    invitesWithVouch: number;
    trading: { withOthers: number; insideOnly: number };
}

export interface VoucherCardData extends VoucherSummary {
    history: VoucherHistoryLine[];
    people: {
        memberPubkey: string;
        callsign: string;
        joinedAt: string | null;
        amount_c: number;
        raised: boolean;
        byInvite: boolean;
        belowZero: boolean;
        left: boolean;
        writtenOff: number;
        vouchesForMe: boolean;
        trading: 'others' | 'inside' | 'none';
    }[];
    canChange?: boolean;
    /** Whether this viewer may stop this budget now: never an owner's; an admin's by an owner only (invites-vouching I5). */
    canStop?: boolean;
}

/** Someone "+ Make someone a voucher" offers (I5): an admin (no entry needed), or someone confirmed on the names list. */
export interface VoucherCandidate { memberPubkey: string; callsign: string; entryId?: string }

export interface VouchersBlockData {
    vouchers: VoucherSummary[];
    /** Invites not used yet that promise a voucher budget, by names-list entry id (the name is on the phone). */
    waiting?: WaitingVoucherRow[];
    /** Whom "+ Make someone a voucher" offers this viewer (I5): admins (an owner's to make) and confirmed names.
     *  `adminsOffered`: the node offers this viewer admins at all (an owner); false: only an owner makes an admin a voucher. */
    candidates?: { admins: VoucherCandidate[]; confirmed: VoucherCandidate[]; adminsOffered: boolean };
    settings: {
        voucherBudget: number;
        memberGift: number;
        presets: number[];
        vouchMax: number;
        vouchesPerPerson: number;
        budgetMax: number;
    };
}

export async function getMyVouching(): Promise<MyVouching | null> {
    const identity = await loadIdentity();
    if (!identity) return null;
    return request<MyVouching>('GET', '/api/vouchers/me');
}

/**
 * A vouch from a profile: `{ vouchAmount }` for a first vouch (a preset), or `{ raiseTo }` for a raise, the total the vouches
 * for this person end at (a preset of the voucher's), never an amount to add. The node lands the difference.
 */
export type VouchPick = { vouchAmount: number } | { raiseTo: number };

export async function vouchForMember(
    memberPubkey: string,
    pick: VouchPick,
): Promise<{ id: string; memberPubkey: string; amount: number; total: number; budget: any }> {
    return request('POST', '/api/vouch', { memberPubkey, ...pick });
}

export async function getVouchersBlock(): Promise<VouchersBlockData> {
    return request<VouchersBlockData>('GET', '/api/names/vouchers');
}

export async function getVoucherCard(memberPubkey: string): Promise<VoucherCardData> {
    return request<VoucherCardData>('GET', `/api/names/vouchers/${encodeURIComponent(memberPubkey)}`);
}

export async function setVoucherBudget(
    memberPubkey: string,
    level: number,
): Promise<VoucherCardData & { changed: boolean }> {
    return request('POST', `/api/names/vouchers/${encodeURIComponent(memberPubkey)}/budget`, { level });
}

/**
 * Make a voucher (I5): someone confirmed on the names list by its entry, or an admin by their key (an owner only). The budget
 * is `amount_c`, whole hundredths (the node refuses the old `amount`); left out, the node gives the community's default.
 */
export async function makeVoucher(who: { entryId: string } | { memberPubkey: string }, amount_c?: number): Promise<VoucherCardData> {
    return request('POST', '/api/names/vouchers', { ...who, ...(amount_c === undefined ? {} : { amount_c }) });
}

/** Stop vouching: the budget ends, its open holds come back; the credit lines given stay. */
export async function stopVoucher(memberPubkey: string): Promise<VoucherCardData> {
    return request('DELETE', `/api/names/vouchers/${encodeURIComponent(memberPubkey)}`);
}

export async function getTrustProfile(targetPubkey: string): Promise<any> {
    return request('POST', '/api/trust/profile', { targetPubkey });
}

/** Your "Show who invited me to other members" (I3; server members.inviter_shown), yours alone. */
export async function getProfilePrivacy(): Promise<{ inviterShown: boolean }> {
    return request('GET', '/api/profile/privacy');
}

export async function setProfilePrivacy(inviterShown: boolean): Promise<{ success: boolean; inviterShown: boolean }> {
    return request('PUT', '/api/profile/privacy', { inviterShown });
}

// ===================== PROFILES =====================

export interface MemberProfile {
    publicKey: string;
    avatar: string | null;
    bio: string;
    contact: {
        value: string;
        visibility: 'hidden' | 'trade_partners' | 'community' | 'friends';
    } | null;
    callsign?: string;
    joinedAt?: string;
    archetype?: string | null;
    /**
     * True only on an enterprise's or a project's profile (the node's MemberProfile.isTreasury, slice E0): the key is
     * kept by its keepers, not a person, and PublicProfilePage hands it to the enterprise page. Absent on a member's.
     */
    isTreasury?: true;
}

export async function updateMemberProfile(publicKey: string, update: {
    avatar?: string | null;
    bio?: string;
    contact?: { value: string; visibility: 'hidden' | 'trade_partners' | 'community' | 'friends' } | null;
    callsign?: string;
    archetype?: string | null;
}): Promise<{ success: boolean; profile: MemberProfile }> {
    const answer = await request<{ success: boolean; profile: MemberProfile }>('POST', '/api/profile/update', { publicKey, ...update });
    // Taken: the page hears it (lib/profile-saved.ts), so the sidebar's picture follows the save.
    ringProfileSaved();
    // A photo the member chose here is the one to offer when they join another community (lib/last-photo.ts); never read for display.
    rememberLastPhoto(update.avatar, nodeAddress());
    return answer;
}

/** Read a member's preference flags (holiday_mode, notify_*). Unset keys are absent. */
export async function getMemberPreferences(publicKey: string): Promise<Record<string, string>> {
    return request('GET', `/api/members/preferences?publicKey=${encodeURIComponent(publicKey)}`);
}

/** Toggle holiday mode. Turning it ON throws (with the open-trade count in the message) when the
 *  member still has in-flight trades. Signed POST — the actor is taken from the signature. */
export async function setHolidayModeApi(enabled: boolean): Promise<{ success: boolean; enabled: boolean; openTrades: number }> {
    const answer = await request<{ success: boolean; enabled: boolean; openTrades: number }>('POST', '/api/members/holiday', { enabled });
    // A copy on the global community comes down and goes back up with the member's listings here.
    onGlobalCopy((copy, identity) => copy.tendCopies(identity));
    return answer;
}

export async function getMemberProfile(publicKey: string, requester?: string): Promise<MemberProfile> {
    const params = new URLSearchParams();
    if (requester) params.set('requester', requester);
    const qs = params.toString();
    return request('GET', `/api/profile/${encodeURIComponent(publicKey)}${qs ? `?${qs}` : ''}`);
}

/**
 * Fetch a member's syndicated channels (The Pulse, Phase 1).
 * Gated like the profile itself. Returns PublicCreatorChannel[].
 */
export async function getPublicChannels(publicKey: string): Promise<{ channels: PublicCreatorChannel[] }> {
    return request('GET', `/api/members/${encodeURIComponent(publicKey)}/channels`);
}

// ===================== PULSE & CHANNELS =====================

export interface MemberCreatorChannel {
    id: string;
    platform: ChannelPlatform;
    url: string | null;
    handle: string | null;
    category: ChannelCategory;
    isPrimaryVideo: boolean;
    supportsAutolist: boolean;
    oauthVerifiedAt: string | null;
    syndicateToNode: boolean;
    postCountSeen?: number | null;
}

export interface PulseFeedItem {
    id: string;
    ownerPubkey: string;
    callsign: string;
    avatarUrl: string | null;
    platform: ChannelPlatform | string;
    category: ChannelCategory | string;
    url: string | null;
    title: string | null;
    thumbnailUrl: string | null;
    publishedAt: string | null;
    source: string;
    isVerified: boolean;
    /** Local knowledge's card only (`source: 'knowledge'`, slice KP): its pages that day. Core's PulseKnowledgeCard. */
    knowledge?: PulseKnowledgeCard['knowledge'];
}

export interface PulseFeedResponse {
    items: PulseFeedItem[];
    nextCursor: string | null;
}

export interface ResolvedPulsePreview {
    channelId: string;
    platform: ChannelPlatform;
    externalId: string | null;
    url: string;
    title: string;
    thumbnailUrl: string | null;
    publishedAt: string | null;
    category: ChannelCategory;
    alreadyImported: boolean;
    existingItemId?: string | null;
}

export interface PostCountNudge {
    channelId: string;
    platform: ChannelPlatform;
    handle: string | null;
    url?: string | null;
    currentCount: number;
    postCountSeen: number;
    newPostsCount: number;
}

/**
 * Fetch pulse feed items.
 * GET /api/pulse/feed
 */
export async function getPulseFeed(options?: {
    cursor?: string | null;
    category?: string | null;
    limit?: number;
    /**
     * Also Local knowledge's cards (slice KP: `with=knowledge`, one a day at most, `source: 'knowledge'`). Only a list that
     * draws them asks (the Pulse page); every other read never holds one. The node gives none under a category.
     */
    withKnowledge?: boolean;
}): Promise<PulseFeedResponse> {
    const params = new URLSearchParams();
    if (options?.cursor) params.set('cursor', options.cursor);
    if (options?.category && options.category !== 'all') params.set('category', options.category);
    if (options?.limit) params.set('limit', String(options.limit));
    if (options?.withKnowledge) params.set('with', PULSE_KNOWLEDGE_WITH);
    const qs = params.toString();
    return request('GET', `/api/pulse/feed${qs ? `?${qs}` : ''}`);
}

/**
 * The caller's own channels, including ones switched off for the feed.
 * Signed POST /api/channels/mine
 */
export async function getMemberChannels(): Promise<{ channels: MemberCreatorChannel[] }> {
    return request('POST', '/api/channels/mine', {});
}

/**
 * Add a new creator channel.
 * Signed POST /api/member/channels
 */
export async function addMemberChannel(data: {
    platform: string;
    url?: string;
    handle?: string;
    category: string;
    syndicateToNode?: boolean;
    isPrimaryVideo?: boolean;
}): Promise<{ success: boolean; channel: MemberCreatorChannel; otherVideoChannels: MemberCreatorChannel[] }> {
    return request('POST', '/api/member/channels', data);
}

/**
 * Update an existing creator channel.
 * Signed POST /api/member/channels/:id
 */
export async function updateMemberChannel(
    id: string,
    data: {
        category?: string;
        syndicateToNode?: boolean;
        isPrimaryVideo?: boolean;
        autopublish?: boolean;
    }
): Promise<{ success: boolean; channel: MemberCreatorChannel }> {
    return request('POST', `/api/member/channels/${encodeURIComponent(id)}`, data);
}

/**
 * Remove a creator channel.
 * Signed POST /api/member/channels/:id/delete
 */
export async function deleteMemberChannel(id: string): Promise<{ success: boolean }> {
    return request('POST', `/api/member/channels/${encodeURIComponent(id)}/delete`, {});
}

/**
 * Preview a post URL for manual intake.
 * Signed POST /api/member/pulse/preview
 */
export async function previewPulsePost(
    url: string,
    channelId?: string
): Promise<{ success: boolean; preview: ResolvedPulsePreview }> {
    return request('POST', '/api/member/pulse/preview', {
        url,
        channelId: channelId || undefined,
    });
}

/**
 * Submit a post manually to The Pulse.
 * Signed POST /api/member/pulse/submit
 */
export async function submitPulsePost(data: {
    url: string;
    channelId: string;
    title?: string;
    thumbnailUrl?: string;
    category?: string;
    externalId?: string;
}): Promise<{ success: boolean; item: PulseFeedItem; deduplicated: boolean }> {
    return request('POST', '/api/member/pulse/submit', data);
}

/**
 * Fetch post count nudges for member's channels.
 * Signed POST /api/member/pulse/nudges
 */
export async function getPulseNudges(): Promise<{ nudges: PostCountNudge[] }> {
    return request('POST', '/api/member/pulse/nudges', {});
}

/**
 * Dismiss a post count nudge by advancing watermark.
 * Signed POST /api/member/pulse/channels/:id/dismiss-nudge
 */
export async function dismissPulseNudge(
    channelId: string,
    seenCount?: number
): Promise<{ success: boolean; channelId: string; postCountSeen: number }> {
    return request('POST', `/api/member/pulse/channels/${encodeURIComponent(channelId)}/dismiss-nudge`, {
        seenCount,
    });
}

/**
 * Mute / un-mute a pulse feed item owned by the member.
 * Signed POST /api/member/pulse/items/:id/mute
 */
export async function mutePulseItem(
    itemId: string,
    muted: boolean
): Promise<{ success: boolean; item?: PulseFeedItem }> {
    return request('POST', `/api/member/pulse/items/${encodeURIComponent(itemId)}/mute`, { muted });
}

/**
 * Delete a pulse feed item owned by the member.
 * Signed POST /api/member/pulse/items/:id/delete
 */
export async function deletePulseItem(itemId: string): Promise<{ success: boolean }> {
    return request('POST', `/api/member/pulse/items/${encodeURIComponent(itemId)}/delete`, {});
}

// ===================== MESSAGING =====================

export interface Conversation {
    id: string;
    /**
     * `event_thread` is an event's chat — its id is the event's post id (docs/events-on-the-map.md §2.1).
     * `group_thread` is a Commons group's chat — its id is the group id (groups redesign, 2026-09-19).
     */
    type: 'dm' | 'group_thread' | 'event_thread';
    name: string | null;
    participants: string[];
    createdBy: string;
    createdAt: string;
    /** When its newest line was written, null while it has none: what the list is ordered by (lib/chat-list-order.ts). */
    lastMessageAt?: string | null;
    postId?: string;
    postTitle?: string;
    postStatus?: string;
    postPhoto?: string | null;
    lastMsgType?: string;
    lastSysType?: string;
    /** A deal's newest line's data (the figure, the two sides' keys, a ruling), when the newest line is a deal's. */
    lastSysData?: Record<string, unknown>;
    unreadCount?: number;
    peerCallsign?: string;
    peerAvatar?: string | null;
    /**
     * A group chat's own picture (the node sends it on a group_thread, Pictures S4): its URL, or null for a group that has
     * none, whose `category` gives the emblem drawn instead. Never another member's face.
     */
    avatarUrl?: string | null;
    category?: string | null;
    /** A group chat's kind when it has one: a place circle's name is shown in the reader's language (core's groupNameShown). */
    groupKind?: string | null;
    peerLastReadAt?: string | null;
    readCursors?: { publicKey: string; lastReadAt: string | null }[];
    /** The member's mute on this chat (set on the phone), null when not muted. */
    mute?: { mutedUntil: string | null; always: boolean } | null;
    /**
     * Where the community holds a stranger's first message as a request (PR #2392, `features.dmRequests`): a direct
     * conversation's request as the reader reads it, null for an ordinary one. Absent where requests are off.
     */
    request?: DmRequest | null;
}

/**
 * A message request on a direct conversation, as the node gives it to one of its two people (server
 * engine/dm-requests.ts RequestView): its state for them, who opened it, and when it was made. The opener only ever reads
 * `pending`, `expired` (30 days on, whatever became of it) or `accepted`.
 */
export interface DmRequest {
    state: 'pending' | 'accepted' | 'ignored' | 'expired';
    from: string;
    at: string;
    /**
     * In the opener's own view of one not accepted only: whether their next line is the request's line, as the node counts
     * their lines (PR #2404 review 4356625513). Absent from the other person's view.
     */
    nextLineIsRequest?: boolean;
    /** Accepted by the reader's own act (the node's RequestView): what let in once counts of a request (lib/let-in.ts). */
    acceptedByYou?: true;
}

/** A request waiting for the reader, as their conversation list gives it apart from their chats. */
export interface DmRequestEntry extends Conversation {
    request: DmRequest;
    /** The opener has added the reader as a friend. */
    addedYou?: boolean;
}

/** The conversation list (GET /api/messages/conversations/:publicKey). `requests` only where requests are on. */
export interface ConversationsAnswer {
    conversations: Conversation[];
    totalUnread: number;
    /** The requests waiting for the reader, newest first (at most 100 named), and how many in all. */
    requests?: { count: number; conversations: DmRequestEntry[] };
}

export enum SystemMessageType {
    ESCROW_CREATED = 'ESCROW_CREATED',
    ESCROW_FUNDED = 'ESCROW_FUNDED',
    ESCROW_RELEASED = 'ESCROW_RELEASED',
    ESCROW_CANCELLED = 'ESCROW_CANCELLED',
    DISPUTE_OPENED = 'DISPUTE_OPENED',
    REVIEW_LEFT = 'REVIEW_LEFT',
    /** A standing deal's record line (due, covered, ended, stopped in the grace): its words are the node's own sentence. */
    STANDING_DEAL = 'STANDING_DEAL'
}

export interface SystemMessageMetadata {
    amount_c?: number;        // The Beans involved
    postId: string;         // Link back to the original post
    actorPubkey: string;    // Who triggered the event (Buyer/Seller)
    txHash?: string;        // The ledger transaction ID for verification
    buyerPubkey?: string;
    sellerPubkey?: string;
    transactionId?: string; // ESCROW_RELEASED: the trade itself (engine escrow.ts)
}

export interface ApiMessage {
    id: string;
    conversationId: string;
    authorPubkey: string;
    ciphertext: string;
    nonce: string;
    type?: 'text' | 'system' | 'image' | 'voice' | 'removed';
    systemType?: SystemMessageType;
    metadata?: string;
    timestamp: string;
    editedAt?: string | null;
    updatedAt?: string | null;
}

export interface MessageAttachment {
    data: string;
    nonce: string;
    mime?: string;
}

/** Its author, on the copy's own page at the global community: the door shuts. An Off is never refused. */
export async function stopTakingQuestions(id: string): Promise<{ success: boolean }> {
    return request('POST', '/api/marketplace/posts/takes-questions', { id, on: false });
}

export async function createConversationApi(
    type: 'dm',
    participants: string[],
    createdBy: string,
    name?: string,
    postId?: string,
): Promise<{ success: boolean; conversation: Conversation }> {
    return request('POST', '/api/messages/conversation', { type, participants, createdBy, name, postId });
}

/**
 * A chat line for the DM and generic routes: sealed to a person, it goes; any other is readable, and goes only past the one
 * check for those, whatever the screen that sends it asked (lib/group-hold.ts readableLineTo).
 */
async function leavingUnlessSealed(conversationId: string, nonce: string, attachment?: MessageAttachment): Promise<(() => void) | undefined> {
    const sealed = isDmEncryptedNonce(nonce) && (!attachment || isDmEncryptedNonce(attachment.nonce));
    return sealed ? undefined : (await readableLineTo(conversationId)).leaving;
}

/** A chat's own answer that shows it locked: noted before any screen has it, so nothing readable goes to it from this page. */
function notedIfLocked<T>(conversationId: string, answer: T): T {
    if (answerShowsLock(answer)) noteAnsweredLocked(conversationId);
    return answer;
}

export async function sendMessageApi(
    conversationId: string,
    authorPubkey: string,
    ciphertext: string,
    nonce: string,
    type?: 'text' | 'image' | 'voice',
    attachment?: MessageAttachment,
    metadata?: string,
    /** The message's own id (a lower-case UUID v4), which a DM line is sealed to: the node stores the line under it. */
    id?: string,
    /** The caller giving up (a voice send's 60 s, lib/voice.ts voiceSendWithin): the request is aborted. */
    signal?: AbortSignal,
): Promise<{ success: boolean; message: ApiMessage }> {
    const leaving = await leavingUnlessSealed(conversationId, nonce, attachment);
    return request('POST', '/api/messages/send', { conversationId, authorPubkey, ciphertext, nonce, type, attachment, metadata, id }, signal, leaving);
}

/**
 * Edit a line: a DM line's new words carry their new signature in their own ciphertext (core dm-crypto.ts, format 4). One
 * that goes readable names its chat (`readableIn`): with none, it is refused.
 */
export async function editMessageApi(
    messageId: string,
    authorPubkey: string,
    ciphertext: string,
    nonce: string,
    readableIn = '',
): Promise<{ success: boolean; message: ApiMessage }> {
    const leaving = await leavingUnlessSealed(readableIn, nonce);
    return request('POST', '/api/messages/edit', { messageId, authorPubkey, ciphertext, nonce }, undefined, leaving);
}

/** Report one line of a direct message with what this reporter hands over for it (core dm-line-report.ts). */
export async function reportDmLineApi(messageId: string, reason: string, disclosure: DmLineDisclosure): Promise<{ success: boolean; duplicate?: boolean }> {
    return request('POST', '/api/messages/report', { messageId, reason, disclosure });
}

export async function toggleMessageReactionApi(
    messageId: string,
    authorPubkey: string,
    emoji: string,
): Promise<{ success: boolean; metadata: string }> {
    return request('POST', '/api/messages/react', { messageId, authorPubkey, emoji });
}

/** `signal`: the caller gives up on it (let in once's time limit, lib/let-in.ts); without one, nothing changes. */
export async function getConversations(publicKey: string, signal?: AbortSignal): Promise<ConversationsAnswer> {
    return request('GET', `/api/messages/conversations/${encodeURIComponent(publicKey)}`, undefined, signal);
}

/**
 * What waits for the signer in this community, in counts alone (GET /api/me/unread): the Chat badge's number, without the
 * whole list. A visitor's row never joined, so the counts route refuses it, yet what is sent to it still waits, in the one
 * list it may read. Both read their number from the list.
 */
export async function getMyUnread(publicKey: string): Promise<UnreadAnswer> {
    try {
        return await request('GET', '/api/me/unread');
    } catch (e) {
        if ((e as { code?: unknown } | null)?.code !== 'not_a_member') throw e;
        const list = await getConversations(publicKey);
        return { unread: list.totalUnread, requests: list.requests?.count ?? 0, asOf: new Date().toISOString() };
    }
}

/**
 * Accept or ignore a message request waiting for the signer, or cancel the signer's own pending request
 * (POST /api/messages/request): the request as they now read it.
 */
export async function decideMessageRequest(conversationId: string, decision: 'accept' | 'ignore' | 'cancel'): Promise<{ success: boolean; request: DmRequest }> {
    return request('POST', '/api/messages/request', { conversationId, decision });
}

/** Ignore every message request waiting for the signer at once (POST /api/messages/request/ignore-all): how many. */
export async function ignoreAllMessageRequests(): Promise<{ success: boolean; ignored: number }> {
    return request('POST', '/api/messages/request/ignore-all', {});
}

export async function markConversationReadApi(pubkey: string, conversationId: string): Promise<void> {
    return request('POST', '/api/messages/mark-read', { pubkey, conversationId });
}

export async function getMessageAttachmentApi(messageId: string): Promise<MessageAttachment> {
    return request('GET', `/api/messages/${encodeURIComponent(messageId)}/attachment`);
}

/**
 * A Commons group's chat as one member sees it (GET /api/groups/:id/chat): its lines (from this member's first epoch on),
 * whether they may post, and, on a node that locks group chats, `encryption` (the current epoch, whether it is stale,
 * this member's first epoch). A node from before locked chats answers without `encryption`.
 */
export interface YourChatMute {
    conversationId: string;
    /** null while muted for good. */
    mutedUntil: string | null;
    always: boolean;
}

export interface GroupChatAnswer {
    conversation: Conversation;
    messages: (ApiMessage & { authorCallsign?: string | null })[];
    role?: GroupRole;
    canPost?: boolean;
    readOnly?: boolean;
    closedAt?: string | null;
    isConvenor?: boolean;
    mute?: YourChatMute | null;
    encryption?: { current: number | null; stale: boolean; fromEpoch: number | null };
}

export async function getGroupChat(groupId: string, limit = 50): Promise<GroupChatAnswer> {
    return notedIfLocked(groupId, await request<GroupChatAnswer>('GET', `/api/groups/${encodeURIComponent(groupId)}/chat?limit=${limit}`));
}

export async function deleteMessageApi(messageId: string): Promise<{ success: boolean; message?: ApiMessage }> {
    return request('POST', '/api/messages/delete', { messageId });
}

export async function removeGroupChatMessage(groupId: string, messageId: string): Promise<{ success: boolean; message?: any }> {
    return request('POST', `/api/groups/${encodeURIComponent(groupId)}/chat/remove`, { messageId });
}

export async function muteChatApi(conversationId: string, duration: '8h' | '1w' | 'always' | 'off'): Promise<{ success: boolean; mute: YourChatMute | null }> {
    return request('POST', '/api/messages/mute', { conversationId, duration });
}

export async function getConversationMessages(conversationId: string, limit = 50, signal?: AbortSignal): Promise<{
    conversation: Conversation;
    messages: ApiMessage[];
}> {
    return notedIfLocked(conversationId, await request<{ conversation: Conversation; messages: ApiMessage[] }>('GET', `/api/messages/${encodeURIComponent(conversationId)}?limit=${limit}`, undefined, signal));
}

// ===================== LEDGER =====================

/** The node's tier for this member — a merit badge that gates nothing (see @beanpool/core getTier). */
export interface TierInfo {
    name: string;
    emoji: string;
}

export interface BalanceInfo {
    balance_c: number;
    floor_c: number;

    tier: TierInfo;
    tierCredit_c?: number;      // the credit `tier` is read from (what they did, never the known grant); memberLevel
    earnedCredit_c?: number;
    grantedCredit?: number;   // genesis/admin grants (separate lane, no vote weight)
    qualifiedValue?: number;  // diversity-capped trade value behind the earned score
    avgRating?: number;       // reputation multiplier inputs
    reviewCount?: number;
    commonsBalance_c: number;
    commons?: number;
    callsign: string;
    trustStats?: {
        tradeCount: number;
        uniquePartners: number;
        ageDays: number;
    };
    /** Credit someone gave them (a vouch, a member's gift) and whether their first Offer has opened it (DESIGN-credit-unlock §2.11). */
    gift?: { held_c: number; open: boolean };
    /** True once the member has a credit line at all (earned, granted or confirmed known). None → false. */
    activated?: boolean;
    /**
     * True if this member keeps *something* — the coarse "show the keeper layer at all" flag.
     * Never gate a specific enterprise's controls on it (#106); use `keeperOf` for that.
     */
    canOperate?: boolean;
    /**
     * Public keys of the enterprises this member may actually drive (#106). Operate controls belong
     * only on these — a control you can't use shouldn't be drawn.
     */
    keeperOf?: string[];
    /** True if this account IS a community treasury (the Commons' trading face), not a person. */
    isTreasury?: boolean;
    /** True if the member has ≥1 live Offer posted (offer covenant, Gate 2). */
    hasLiveOffer?: boolean;
    /** Trust Model v3 — the floor you may actually reach now = shallower of earned limit & what your live Offers unlock. */
    usableFloor_c?: number;
    /** Trust Model v3 — count of currently-live Offers (drives the offer-band credit ladder). */
    liveOffers?: number;
    /** The known floor's part of the limit (community modes slice 4): one live Offer unlocks all of it. Absent from an older node. */
    knownGrant_c?: number;
    /** The credit line people gave you (a vouch, a member's gift), less what you passed on: one live Offer opens it. Absent from an older node. */
    roomHeld_c?: number;
    /** Trust Model v3 — true when your debt is below your usable floor (spending is frozen until you recover or post Offers). */
    frozen?: boolean;
    /** The community's admins froze your known floor (an exception) / your whole line (the manager's Freeze). Absent from an older node. */
    knownFrozen?: boolean;
    creditFrozen?: boolean;
    vouchedBy?: Array<{
        memberPubkey: string;
        callsign: string;
        amount_c: number;
        at: string;
    }>;
}

export interface Transaction {
    id: string;
    from: string;
    to: string;
    amount_c: number;
    fee_c?: number;
    memo: string;
    timestamp: string;
    /** The enterprise on the row's other side, by the node's word (its name null when it has none to show); null when it is none. */
    enterprise?: { name: string | null } | null;
}

export async function getBalance(publicKey: string): Promise<BalanceInfo> {
    return request('GET', `/api/ledger/balance/${encodeURIComponent(publicKey)}`);
}

/** A send of `amount_c` whole hundredths of a Bean (the node refuses anything else, and the old `amount`, with 400). */
export async function sendTransfer(from: string, to: string, amount_c: number, memo: string): Promise<{ success: boolean; transaction: Transaction }> {
    return request('POST', '/api/ledger/transfer', { from, to, amount_c, memo });
}

export async function getTransactions(publicKey?: string, limit = 50, signal?: AbortSignal): Promise<Transaction[]> {
    const params = new URLSearchParams();
    if (publicKey) params.set('publicKey', publicKey);
    params.set('limit', String(limit));
    return request('GET', `/api/ledger/transactions?${params}`, undefined, signal);
}

// ===================== MARKETPLACE =====================

export type EventRsvpStatus = 'going' | 'interested';

export interface MarketplacePost {
    /** The community a post came from, when it came from another: the host's row offers no copy of one. */
    originNode?: string | null;
    /** A member's copy on the global community (@beanpool/core eventCopyOf): no author, no RSVP, no deal. */
    shownCopy?: boolean;
    shownFrom?: ShownFromLine;
    /** Its price at home, for its words alone (core copyPriceLine). */
    shownPrice?: string;
    /** Its member takes questions about it: a member's read has their name and key (@beanpool/core copyAsk). */
    takesQuestions?: boolean;
    id: string;
    type: 'offer' | 'need' | 'poll' | 'event';
    category: string;
    title: string;
    description: string;
    price_c: number;
    priceType: 'fixed' | 'each' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'per_kg';
    /** Priced for each one only (DESIGN-per-item-price-fable.md §3): how many can be taken up now, and the price for all of them as stored (core per-item.ts, where lot is `ItemLot | null`). */
    unitsLeft?: number;
    lot?: { units: number; price_c: number } | null;
    authorPublicKey: string;
    authorCallsign: string;
    createdAt: string;
    /** Every change on the node moves this; a pushed copy older than the one held is not applied (lib/live-posts). */
    updatedAt?: string;
    active: boolean;
    status: 'active' | 'pending' | 'paused' | 'completed' | 'cancelled';
    pinnedUntil?: string | null;
    pinnedAt?: string | null;
    repeatable: boolean;
    lendable?: boolean;
    /** #108: a real cash outlay is involved (fuel / consumables used up doing the job). No amount by
     *  design — the app never touches the money, so terms are agreed in the chat. */
    cashAlsoNeeded?: boolean;
    /** #143 step 4: how far the listing travels ('local' | 'peers' | 'everywhere'). */
    reach?: PostReach;
    /** Peer ids named when `reach === 'peers'` (returned to the listing's author). */
    reachPeers?: string[];
    acceptedBy?: string;
    acceptedByCallsign?: string;
    acceptedAt?: string;
    pendingTransactionId?: string;
    completedAt?: string;
    lat?: number;
    lng?: number;
    /** How far from the point a read gave (`lat`/`lng`), as the node measured it: km, null for a listing with no place. */
    distanceKm?: number | null;
    photos?: string[];
    /** Each photo's focus, the part a card's crop keeps, beside `photos` (@beanpool/core photo-focus.ts). Only on a post with one. */
    photoFocus?: Array<PhotoFocus | null>;
    tags?: string | string[];
    /** The tags its author typed, absent for none (DESIGN-tags-free-entry-fable.md §2). */
    freeTags?: string[];
    /** The shop this listing belongs to, or null/undefined. */
    shopId?: string | null;
    authorEnergyCycled?: number;
    authorFoundingNeeded?: boolean; // author has no completed trades yet — their first trade unlocks their floor
    /** The author's face, carried on the row for a member's read (null for a visitor's, and for no photo). */
    authorAvatarUrl?: string | null;
    /** The shop banner URL of the author enterprise (Pictures S6). */
    authorBannerUrl?: string | null;
    pollOptions?: Array<{ id: string; text: string; votes?: number; percentage?: number; newOrWordsVotes?: number; other?: boolean }>;
    pollClosesAt?: string;
    /** A poll its creator made an open vote: members see who chose what (pollVotes). Otherwise anonymous. */
    pollOpenVote?: boolean;
    totalVotes?: number;
    /** How many of the votes came from new or 12-word accounts (the global node's public polls; @beanpool/core poll-vote-origins). */
    pollNewOrWordsVotes?: number;
    userVotedOptionId?: string;
    /** The reader has answered this sealed poll, which is all the node knows of it (@beanpool/core pollIsSealed). */
    pollAnswered?: boolean;
    pollVotes?: Array<{ voterPubkey: string; voterCallsign?: string; optionId: string; createdAt: string }>;
    // Audience scoping (docs/the-commons.md §9, Item 10)
    audienceScope?: 'public' | 'group' | 'direct';
    targetGroupId?: string;
    targetGroupName?: string;
    targetPubkey?: string;
    assignedTo?: string;
    // Events (docs/events-on-the-map.md §2.1). Times are ISO UTC.
    eventStartAt?: string;
    eventEndAt?: string;
    eventPlaceName?: string;
    /** Sent only to the host and to members marked Going (where the host lets people in, the ones let in). */
    eventPrivateNote?: string;
    /** The host lets people in to the note and the chat (DESIGN-global-member-privacy-fable.md §2); absent where not. */
    eventHostLetsIn?: true;
    /** Where the host lets people in: whether they have let this viewer in; null with no RSVP. */
    myLetIn?: boolean | null;
    eventState?: 'scheduled' | 'updated' | 'cancelled';
    /**
     * The clock the host set, "YYYY-MM-DDTHH:MM", and the zone it is in (an IANA id). The node made the instants above
     * from them (DESIGN-event-times §1-§2). Absent from a node that predates them.
     */
    eventStartLocal?: string;
    eventEndLocal?: string;
    eventTz?: string;
    /** An online event: no pin and no place. */
    eventOnline?: boolean;
    /** Where to join an online event. Sent only to the host and to members marked Going, like the note. */
    eventLink?: string;
    /**
     * A repeating event (DESIGN-event-times §8): its rule (the pattern plus the host's clock and each date's length), its
     * last date ("YYYY-MM-DD"; absent = until cancelled) and its cancelled dates. The times above are its NEXT date.
     */
    eventRepeat?: RepeatPattern & { time?: string; minutes?: number };
    eventRepeatUntil?: string;
    eventRepeatSkips?: string[];
    /** Read by id: the series' next dates, the current one first, cancelled ones marked. */
    eventNextDates?: EventNextDate[];
    /** The viewer's RSVP for one of the series' earlier dates ("You went on 16 Oct"). */
    myLastRsvp?: { status: EventRsvpStatus; occurrenceAt: string };
    goingCount?: number;
    interestedCount?: number;
    /** The viewer's own RSVP; null when they have none. */
    myRsvp?: EventRsvpStatus | null;
    /** Host only: who has RSVPd, and (where the host lets people in) when each was let in. */
    eventRsvps?: Array<{ memberPubkey: string; memberCallsign?: string; status: EventRsvpStatus; updatedAt: string; letInAt?: string | null }>;
}

export interface MarketplaceTransaction {
    id: string;
    postId: string;
    postTitle: string;
    buyerPublicKey: string;
    buyerCallsign: string;
    sellerPublicKey: string;
    sellerCallsign: string;
    amount_c: number;
    hours?: number;
    status: 'requested' | 'rejected' | 'pending' | 'completed' | 'cancelled';
    createdAt: string;
    completedAt?: string;
    ratedByBuyer?: boolean;
    ratedBySeller?: boolean;
    postType?: string;
    postAuthorPublicKey?: string;
    postRepeatable?: boolean;
    postLendable?: boolean;
    /** A deal on an Offer priced for each one (DESIGN-per-item-price-fable.md §3): 'each' (`hours` is how many) or 'lot' (all of them). */
    itemOption?: 'each' | 'lot';
    /**
     * A period of a standing deal (DESIGN-standing-deals-fable §2.3; the node's read, @beanpool/engine escrow.ts): which one
     * and its number; on its CURRENT period's row only, its phase, Beans per period, unit, count (null: until stopped), when
     * the node next acts, its start, since when it is short, and whether either side has tapped Stop.
     */
    standingId?: string;
    periodNo?: number;
    standingPhase?: StandingPhase;
    standingBeans_c?: number;
    standingUnit?: StandingPeriodUnit;
    standingMaxPeriods?: number | null;
    standingNextDueAt?: string;
    standingStartsAt?: string;
    standingShortSince?: string | null;
    /** On an ended standing deal's current row: why it ended, who tapped Stop (if anyone) and when it ended (its History line). */
    standingEndedReason?: string | null;
    standingStoppedBy?: string | null;
    standingEndedAt?: string | null;
    standingStopped?: boolean;
    /**
     * A short week (DESIGN-getting-paid-fable §5), on a running standing deal's current row: what the period due costs when
     * lowered by agreement (absent at the full price), the payer's open ask, and how many asks are left (a node that takes a
     * lowering always sends it: core standingLowerable shows no lowering without it).
     */
    standingDueBeans_c?: number;
    standingAsk?: StandingAsk | null;
    standingAsksLeft?: number;
}

export async function getMarketplacePosts(filter?: {
    id?: string;
    type?: string;
    /**
     * Post types to include, comma-separated. Events are opt-in on the node (docs/events-on-the-map.md §2.6):
     * a list without `types` (or `type=event`) never contains one.
     */
    types?: string;
    category?: string;
    author?: string;
    beansOnly?: boolean;
    updatedAfter?: string;
    audienceScope?: string;
    targetGroupId?: string;
    q?: string;
    limit?: number;
    offset?: number;
    /** Distance search (routes/distance-query.ts): a point, a radius around it, nearest first. Each post then carries `distanceKm`. */
    lat?: number;
    lng?: number;
    radiusKm?: number;
    sort?: 'distance' | 'recent';
    /** Online events only, wherever they are (DESIGN-event-times §9): a read by radius never meets them. Needs events in `types`. */
    online?: boolean;
    /** Enterprise's listings as its keeper reads them: includes paused listings (routes/marketplace.ts). */
    keeper?: boolean;
    /** Tag filter: comma-separated tag ids or array (routes/marketplace.ts, DESIGN-owner-seeding-tags-fable.md §4.6) */
    tags?: string | string[];
    /** Listings carrying exactly one of these typed tags, as stored (`free=`, DESIGN-tags-free-entry-fable.md §4). */
    free?: string[];
}, signal?: AbortSignal): Promise<MarketplacePost[]> {
    const params = new URLSearchParams();
    if (filter?.id) params.set('id', filter.id);
    if (filter?.type) params.set('type', filter.type);
    if (filter?.types) params.set('types', filter.types);
    if (filter?.category) params.set('category', filter.category);
    if (filter?.author) params.set('author', filter.author);
    if (filter?.keeper) params.set('keeper', '1');
    if (filter?.beansOnly) params.set('beansOnly', 'true');
    if (filter?.updatedAfter) params.set('updatedAfter', filter.updatedAfter);
    if (filter?.audienceScope) params.set('audienceScope', filter.audienceScope);
    if (filter?.targetGroupId) params.set('targetGroupId', filter.targetGroupId);
    if (filter?.q) params.set('q', filter.q);
    if (filter?.tags) {
        const tagVal = Array.isArray(filter.tags) ? filter.tags.filter(Boolean).join(',') : filter.tags;
        if (tagVal) params.set('tags', tagVal);
    }
    if (filter?.free?.length) params.set('free', filter.free.join(','));
    if (filter?.limit) params.set('limit', String(filter.limit));
    if (filter?.offset) params.set('offset', String(filter.offset));
    if (filter?.lat != null && filter?.lng != null) {
        params.set('lat', String(filter.lat));
        params.set('lng', String(filter.lng));
        if (filter.radiusKm != null) params.set('radiusKm', String(filter.radiusKm));
    }
    if (filter?.sort) params.set('sort', filter.sort);
    if (filter?.online) params.set('online', '1');
    return request('GET', `/api/marketplace/posts?${params}`, undefined, signal);
}

export async function createMarketplacePost(post: {
    type: 'offer' | 'need' | 'poll' | 'event';
    category: string;
    title: string;
    description: string;
    /** The price, whole hundredths of a Bean (0: free). */
    price_c: number;
    priceType?: 'fixed' | 'each' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'per_kg';
    /** Priced for each one (DESIGN-per-item-price-fable.md §3): how many the seller has (1 to 9,999) and, optionally, the price for all of them. */
    unitsLeft?: number;
    lot?: { price_c: number };
    authorPublicKey: string;
    lat?: number;
    lng?: number;
    photos?: string[];
    /** Each photo's focus, beside `photos` (@beanpool/core photo-focus.ts): sent only when the member set one; null clears it on an edit. */
    photoFocus?: Array<PhotoFocus | null> | null;
    repeatable?: boolean;
    cashAlsoNeeded?: boolean;
    tags?: string[];
    freeTags?: string[];
    /** #143 step 4: how far the listing travels. Omitted → the server defaults it to 'local'. */
    reach?: PostReach;
    /** Peer ids, only meaningful with reach 'peers'. An empty list makes the server keep it local. */
    reachPeers?: string[];
    pollOptions?: Array<{ id: string; text: string }>;
    durationDays?: number;
    /** A poll only: true makes it an open vote (members see who chose what). Left out, it is anonymous. */
    pollOpenVote?: boolean;
    /** Offer a typed Other (@beanpool/core poll-other). */
    pollOther?: boolean;
    audienceScope?: 'public' | 'group' | 'direct';
    targetGroupId?: string;
    targetPubkey?: string;
    assignedTo?: string;
    /** Events: ISO UTC. The end is optional; the node sets start + 2 hours. */
    eventStartAt?: string;
    eventEndAt?: string;
    eventPlaceName?: string;
    eventPrivateNote?: string;
    eventHostLetsIn?: boolean;
    /** The clock the host typed and its zone: the node works out the instants from these (DESIGN-event-times §2). */
    eventStartLocal?: string;
    eventEndLocal?: string;
    eventTz?: string;
    eventOnline?: boolean;
    eventLink?: string;
    /** A shop only: author's own shop id to put the offer into. */
    shopId?: string;
    /** How it repeats (the pattern only; the node adds the clock and length) and its last date; null = a one-off. */
    eventRepeat?: RepeatPattern | null;
    eventRepeatUntil?: string | null;
}): Promise<{ success: boolean; post: MarketplacePost; eventTimeAdjusted?: EventTimeAdjusted; giftOpened?: unknown }> {
    // `giftOpened`: this Post opened credit someone gave the member (DESIGN-credit-unlock-offer-fable.md §2.8): the thank-you.
    return request('POST', '/api/marketplace/posts', post);
}

// ===================== GROUPS =====================
// Docs: docs/the-commons.md §9 (Item 10)
// Hard rules: roles are convenor / member / observer. Never "steward", never "admin".
// A group is an audience scope and NOTHING else.

export type GroupRole = 'convenor' | 'member' | 'observer';
export type JoinPolicy = 'open' | 'request_to_join' | 'invite_only';
export type GroupCategory = 'working_group' | 'social' | 'guild' | 'project' | 'general';
export type GroupMemberStatus = 'active' | 'pending_approval' | 'invited' | 'removed';

export interface Group {
    id: string;
    name: string;
    slug: string;
    /** 'circle' on a place circle (@beanpool/core place-circle.ts): its name and purpose are shown in the member's language. */
    kind?: 'circle';
    /** A place circle's own rows, for someone in it. */
    circle?: CircleCard;
    description?: string;
    avatarUrl?: string | null;
    category: GroupCategory;
    createdBy: string;
    joinPolicy: JoinPolicy;
    createdAt: string;
    updatedAt?: string;
    memberCount?: number;
    viewerRole?: GroupRole | null;
    viewerStatus?: GroupMemberStatus | null;
    convenorPubkey?: string;
    convenorCallsign?: string;
    convenorAvatarUrl?: string | null;
    /** The group's LEAD convenor (2026-09-23): the one nobody can remove or demote. */
    leadPubkey?: string | null;
    leadCallsign?: string;
    /** When its members closed it by a vote (GET /api/groups/:id), or null: it stays to read and takes nothing new. */
    closedAt?: string | null;
    readOnly?: boolean;
}

export interface GroupMember {
    groupId: string;
    memberPubkey: string;
    callsign?: string;
    avatarUrl?: string | null;
    role: GroupRole;
    status: GroupMemberStatus;
    joinedAt: string;
    invitedBy?: string | null;
    updatedAt?: string;
}

export async function getGroups(filter?: { category?: string; q?: string; member?: string; limit?: number; offset?: number }): Promise<Group[]> {
    const params = new URLSearchParams();
    if (filter?.category) params.set('category', filter.category);
    if (filter?.q) params.set('q', filter.q);
    if (filter?.member) params.set('member', filter.member);
    if (filter?.limit) params.set('limit', String(filter.limit));
    if (filter?.offset) params.set('offset', String(filter.offset));
    const qs = params.toString();
    return request('GET', `/api/groups${qs ? `?${qs}` : ''}`);
}

export interface YourChat {
    /** 'circle' on a place circle: its name is shown in the member's language. */
    groupKind?: string;
    kind: 'group' | 'enterprise' | 'event';
    badge: string | null;
    lifecycle?: 'ongoing' | 'bounded';
    id: string;
    conversationId: string;
    name: string;
    avatarUrl: string | null;
    role: string;
    category?: string;
    joinPolicy?: string;
    eventStartAt?: string | null;
    eventEndAt?: string | null;
    readOnly?: boolean;
    lastMessage?: any;
    unreadCount?: number;
    mute?: any;
    lastActivityAt?: string;
}

export interface YourGroupsResponse {
    items: YourChat[];
    totalUnread?: number;
    invites?: any[];
}

export async function getYourGroups(): Promise<YourGroupsResponse> {
    return request('GET', '/api/your-groups');
}

export async function getGroup(id: string): Promise<Group> {
    return request('GET', `/api/groups/${encodeURIComponent(id)}`);
}

export async function createGroup(data: {
    name: string;
    slug?: string;
    description?: string;
    avatarUrl?: string;
    category?: GroupCategory | string;
    joinPolicy?: JoinPolicy;
}): Promise<Group> {
    return request('POST', '/api/groups', data);
}

export async function joinGroup(groupId: string): Promise<{ success: boolean; member: GroupMember }> {
    return request('POST', `/api/groups/${encodeURIComponent(groupId)}/join`);
}

export async function getGroupMembers(groupId: string, filter?: { status?: string; role?: string }): Promise<GroupMember[]> {
    const params = new URLSearchParams();
    if (filter?.status) params.set('status', filter.status);
    if (filter?.role) params.set('role', filter.role);
    const qs = params.toString();
    return request('GET', `/api/groups/${encodeURIComponent(groupId)}/members${qs ? `?${qs}` : ''}`);
}

/**
 * Who has been invited to a group and has not joined yet, and which of the viewer's own invitations were declined, as the
 * node lets THIS member read them (a convenor every pending one, any other member the ones they made; the node decides,
 * not this app). Null when the node won't say (an older node, a refusal, no signal): the group's page then draws no list.
 * Withdrawing a pending one is withdrawGroupInvitation (its own request, refused once they have joined), never removeGroupMember.
 */
export async function getGroupInvitations(groupId: string): Promise<GroupInvitations | null> {
    try {
        return readGroupInvitations(await request('GET', `/api/groups/${encodeURIComponent(groupId)}/invitations`));
    } catch (e) {
        console.warn('[Groups] Failed to fetch the invitations:', e);
        return null;
    }
}

/**
 * Takes back an invitation still open: a convenor's for anyone's, the sender's for their own (the node decides). Its own
 * request, never removeGroupMember: the list on screen may be minutes old, and if the person has accepted since, a
 * removal would remove a member who just joined. The node withdraws only a row still invited and otherwise refuses, 409,
 * saying they have joined (the thrown error carries those words).
 */
export async function withdrawGroupInvitation(groupId: string, memberPubkey: string): Promise<{ success: boolean }> {
    return request('DELETE', `/api/groups/${encodeURIComponent(groupId)}/invitations/${encodeURIComponent(memberPubkey)}`);
}

export async function approveGroupMember(groupId: string, memberPubkey: string): Promise<{ success: boolean; member: GroupMember }> {
    return request('POST', `/api/groups/${encodeURIComponent(groupId)}/members`, {
        memberPubkey,
        action: 'approve'
    });
}

export async function inviteGroupMember(groupId: string, memberPubkey: string, role: GroupRole = 'member'): Promise<{ success: boolean; member: GroupMember }> {
    return request('POST', `/api/groups/${encodeURIComponent(groupId)}/members`, {
        memberPubkey,
        role,
        action: 'invite'
    });
}

export async function setGroupMemberRole(groupId: string, memberPubkey: string, role: GroupRole): Promise<{ success: boolean; member: GroupMember }> {
    return request('PATCH', `/api/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(memberPubkey)}`, {
        role
    });
}

export async function removeGroupMember(groupId: string, memberPubkey: string): Promise<{ success: boolean }> {
    return request('DELETE', `/api/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(memberPubkey)}`);
}

/**
 * The lead convenor hands the lead on (2026-09-23). The target must be an active convenor, or an active member who
 * becomes a convenor in the same step. Nobody can take the lead off the lead, so this is the only way it moves
 * by hand.
 */
export async function handOverGroupLead(groupId: string, targetPubkey: string): Promise<{ success: boolean; member: GroupMember }> {
    return request('POST', `/api/groups/${encodeURIComponent(groupId)}/lead`, { targetPubkey });
}

/**
 * The quiet-lead vote (2026-09-23). A group's lead cannot be removed or demoted by anyone, so a lead who has gone
 * quiet — or whose account a node admin has suspended — leaves the group stuck; the 30-day-silence vote is its way
 * out. The rules are the server's alone (apps/server/src/engine/group-succession.ts); these three calls are all a
 * screen needs, and `silence`, `proposals` and `canPropose` are what it may read.
 *
 * Group members only. A node older than the route answers 404, which `isRouteMissing` turns into a quiet hide.
 */
export async function getGroupSuccession(groupId: string): Promise<GroupSuccessionData> {
    return request('GET', `/api/groups/${encodeURIComponent(groupId)}/succession`);
}

/** Propose one member of the electorate as the new lead. Proposing yourself is allowed; it counts as your yes. */
export async function proposeGroupSuccession(groupId: string, candidatePubkey: string): Promise<{
    success: boolean;
    executed: boolean;
    proposal: GroupSuccessionProposal;
}> {
    return request('POST', `/api/groups/${encodeURIComponent(groupId)}/succession/propose`, { candidatePubkey });
}

/** Yes or no, once. The server refuses a second vote; nothing here can change one. */
export async function voteGroupSuccession(groupId: string, proposalId: string, choice: 'yes' | 'no'): Promise<{
    success: boolean;
    executed: boolean;
    proposal: GroupSuccessionProposal;
}> {
    return request(
        'POST',
        `/api/groups/${encodeURIComponent(groupId)}/succession/${encodeURIComponent(proposalId)}/vote`,
        { choice },
    );
}

export async function updateGroup(groupId: string, data: {
    name?: string;
    description?: string;
    avatarUrl?: string;
    category?: GroupCategory | string;
    joinPolicy?: JoinPolicy;
}): Promise<{ success: boolean; group: Group }> {
    return request('PATCH', `/api/groups/${encodeURIComponent(groupId)}`, data);
}

export async function deleteGroupPost(groupId: string, postId: string): Promise<{ success: boolean }> {
    return request('DELETE', `/api/groups/${encodeURIComponent(groupId)}/posts/${encodeURIComponent(postId)}`);
}

export async function votePoll(postId: string, optionId: string, otherWords?: string): Promise<{ success: boolean; post: MarketplacePost }> {
    return request('POST', `/api/marketplace/posts/${postId}/vote`, otherWords === undefined ? { optionId } : { optionId, otherWords });
}

/** A poll's typed answers as its maker or an owner reads them (apps/server engine/poll-other.ts). */
export interface PollOtherRead {
    state: 'held' | 'open';
    count: number;
    answers: Array<{ id: string; words: string; reported: boolean }>;
    removed: number;
    canRemove: boolean;
}

/**
 * When the node says this member's next poll can start (a member starts one a week, engine/poll-week.ts), asked before the poll
 * form opens: the time in ms, or null when they may start one now, when the node is one from before the rule, or when it cannot
 * be asked. It gates nothing: the node checks again at Create.
 */
export async function getPollNextStart(): Promise<number | null> {
    try {
        return pollNextStartMs(await request<unknown>('GET', POLL_NEXT_START_PATH));
    } catch {
        return null;
    }
}

export async function getPollOtherAnswers(postId: string): Promise<PollOtherRead> {
    return request('GET', `/api/marketplace/posts/${encodeURIComponent(postId)}/other-answers`);
}

export async function reportPollOtherAnswer(postId: string, answerId: string): Promise<{ success: boolean }> {
    return request('POST', `/api/marketplace/posts/${encodeURIComponent(postId)}/other-answers/${encodeURIComponent(answerId)}/report`, {});
}

export async function removePollOtherAnswer(postId: string, answerId: string): Promise<{ success: boolean }> {
    return request('POST', `/api/marketplace/posts/${encodeURIComponent(postId)}/other-answers/${encodeURIComponent(answerId)}/remove`, {});
}

let myNodeRoleRead: Promise<string | null | undefined> | null = null;

/**
 * The signer's role here (GET /api/node-admin/me), asked once a page load, and only by a card that has something to offer an owner.
 * It decides nothing: the node checks every read. A role, null (the node answered: no role), or undefined (it did not answer:
 * not known, and asked again next time), so a card never mistakes "not heard" for "not an admin".
 */
export function myNodeRoleOnce(): Promise<string | null | undefined> {
    myNodeRoleRead ??= (request('GET', '/api/node-admin/me') as Promise<{ role?: string | null }>)
        .then(r => r?.role ?? null)
        .catch(() => { myNodeRoleRead = null; return undefined; });
    return myNodeRoleRead;
}

/** RSVP to an event as the signed member: Going, Interested, or null for not going. */
export async function rsvpEvent(postId: string, status: EventRsvpStatus | null): Promise<{ success: boolean; post: MarketplacePost | null }> {
    return request('POST', `/api/marketplace/posts/${encodeURIComponent(postId)}/rsvp`, { status });
}

/**
 * The host lets a Going member in to the note and the chat, takes it back (`letIn` false), or lets everyone waiting in
 * (DESIGN-global-member-privacy-fable.md §2.2). Answers the event as the host sees it.
 */
export async function letInToEvent(postId: string, who: { memberPublicKey: string } | { everyone: true }, letIn = true): Promise<{ success: boolean; post: MarketplacePost; changed: number }> {
    return request('POST', `/api/marketplace/posts/${encodeURIComponent(postId)}/let-in`, { ...who, letIn });
}

/**
 * The signer's own upcoming RSVPs, soonest first — what "Your events" shows (the shared contract).
 * A node older than this route answers 404; `isRouteMissing` is how the row hides itself there.
 */
export async function getMyEvents(): Promise<MyEvent[]> {
    const res = await request<MyEvent[] | { events?: MyEvent[] }>('GET', '/api/events/mine');
    return Array.isArray(res) ? res : (res?.events ?? []);
}

/**
 * This member's reminders for ONE event: the allowed offsets, or `null` to go back to their default.
 * Allowed only on an event they have an RSVP on — the node answers 403 otherwise.
 */
export async function setEventReminder(postId: string, offsets: number[] | null): Promise<{ success: boolean }> {
    return request('PUT', `/api/events/${encodeURIComponent(postId)}/reminder`, { offsets });
}

export async function closePoll(postId: string): Promise<{ success: boolean; post: MarketplacePost }> {
    return request('POST', `/api/marketplace/posts/${postId}/close`, {});
}

/** How far a listing travels (#143 step 4). Mirrors PostReach in @beanpool/core. */
export type PostReach = 'local' | 'peers' | 'everywhere';

export interface ReachablePeer {
    peerId: string;
    callsign: string | null;
}

/**
 * The communities a listing can be aimed at — peers this node actually settles with.
 *
 * Empty on any node without federation configured, which is most of them, and the compose form uses that to
 * hide the reach chooser entirely rather than offer a decision about nothing.
 */
export async function getReachablePeers(): Promise<{ peers: ReachablePeer[] }> {
    return request('GET', '/api/federation/reachable-peers');
}

/** What a keeper may commission across one boundary right now (#143 step 5). */
export interface CommissionCapacity {
    peerId: string;
    treasuryPubkey: string;
    /** "eastgippy Link". */
    name: string;
    /** The peer's public URL — matches `originNode` on a cached listing, which is how the two are joined. */
    originNode: string | null;
    /** The tab, signed. Positive = we owe them, negative = they owe us. */
    energyBalance: number;
    ceiling: number;
    /** `ceiling − energyBalance`, floored at 0. Fee included, so it is what an amount must fit inside. */
    allowance: number;
    /** How much of the allowance is credit already earned rather than fresh discretion. */
    /** Every figure here is whole hundredths of a Bean (federation-commission.ts CommissionCapacity). */
    redeemable: number;
    treasuryBalance: number;
    commonsBalance: number;
}

/**
 * The links THIS member keeps, with what each may commission.
 *
 * Empty for almost everyone — a member who keeps no link, and every node without federation. The marketplace
 * uses that to decide whether a remote listing gets a commission action at all, so nobody is shown a button
 * they cannot press.
 */
export async function getCommissionCapacity(): Promise<{ links: CommissionCapacity[] }> {
    return request('GET', '/api/federation/commission/capacity');
}

/**
 * Commission a partner community's listing on behalf of the link, funded from the Commons pot.
 *
 * `amount` is optional and defaults to the listing's own price server-side. A 200 means settled, 202 means
 * in flight and recovery will finish it — `request` surfaces the body either way, so the caller reads
 * `status` rather than assuming success.
 */
export async function commissionListing(postId: string, amount_c?: number): Promise<{
    status: 'settled' | 'pending' | 'refused' | 'reversed';
    amount_c: number;
    fee_c: number;
    drawnFromCommons: number;
    commissionedBy: string;
    peer: string;
    listing: string;
}> {
    return request('POST', '/api/federation/commission', amount_c === undefined ? { postId } : { postId, amount_c });
}

/** `post`: the listing as the page had it, so its copy on global comes down even where this browser holds no pair for it. */
export async function removeMarketplacePost(id: string, authorPublicKey: string, post?: MarketplacePost): Promise<{ success: boolean }> {
    const answer = await request<{ success: boolean }>('POST', '/api/marketplace/posts/remove', { id, authorPublicKey });
    onGlobalCopy((copy, identity) => copy.stopShowing(id, identity, post?.id === id ? post : undefined));
    return answer;
}

export async function updateMarketplacePost(
    id: string,
    authorPublicKey: string,
    updates: {
        type?: 'offer' | 'need';
        category?: string;
        title?: string;
        description?: string;
        price_c?: number;
        priceType?: 'fixed' | 'each' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'per_kg';
        /**
         * Priced for each one (§4.6): the count, the count the screen read (the node writes a changed count only if the row still
         * holds it, else 409 `units_changed` with `unitsLeft`), and the price for all of them: `{ price_c }` sets it, null clears
         * it, absent keeps what is stored.
         */
        unitsLeft?: number;
        unitsLeftWas?: number;
        lot?: { price_c: number } | null;
        lat?: number;
        lng?: number;
        repeatable?: boolean;
        cashAlsoNeeded?: boolean;
        reach?: PostReach;
        reachPeers?: string[];
        photos?: string[];
        /** Each photo's focus, beside `photos` (@beanpool/core photo-focus.ts): sent only when the member set one; null clears it on an edit. */
        photoFocus?: Array<PhotoFocus | null> | null;
        tags?: string[];
        /** Named only when the member changed them: absent leaves them, [] clears them. */
        freeTags?: string[];
        shopId?: string | null;
        // Events (docs/events-on-the-map.md §2.2). A cleared end is '' — the node sets start + 2 hours.
        eventStartAt?: string;
        eventEndAt?: string;
        eventPlaceName?: string;
        eventPrivateNote?: string;
        eventHostLetsIn?: boolean;
        eventStartLocal?: string;
        eventEndLocal?: string;
        eventTz?: string;
        eventOnline?: boolean;
        eventLink?: string;
        eventRepeat?: RepeatPattern | null;
        eventRepeatUntil?: string | null;
    },
): Promise<{ success: boolean; post: MarketplacePost; eventTimeAdjusted?: EventTimeAdjusted }> {
    const answer = await request<any>('POST', '/api/marketplace/posts/update', { id, authorPublicKey, ...updates });
    if (answer?.post) onGlobalCopy((copy, identity) => copy.repeatOnCopy(answer.post, identity));
    return answer;
}

/** One of a repeating event's next dates, as the node sends them on a by-id read. */
/** One of a series' next dates. `endAt` from a node with confirmation 2 of #1993: a cancelled date the event has passed is listed until then. */
export interface EventNextDate { date: string; startLocal: string; startAt: string; endAt?: string; cancelled: boolean }

/**
 * "Cancel this date" of a repeating event (`cancelled` true), or "Bring it back" (false): the host only, signed
 * (DESIGN-event-times §8). Cancelling the current date moves the event to its next date at once; the answer is the event.
 */
export async function setEventDateCancelled(postId: string, date: string, cancelled: boolean): Promise<{ success: boolean; post: MarketplacePost; skips: string[] }> {
    const answer = await request<{ success: boolean; post: MarketplacePost; skips: string[] }>(cancelled ? 'POST' : 'DELETE', `/api/events/${encodeURIComponent(postId)}/skip`, { date });
    if (answer?.post) onGlobalCopy((copy, identity) => copy.repeatOnCopy(answer.post as never, identity));
    return answer;
}

// ===================== EVENT TIME ZONES (DESIGN-event-times §2) =====================

/** A clock the node moved (DST gap) or chose between (DST overlap) when it saved: asked for one, saved the other. */
export interface EventClockAdjustment { kind: 'gap' | 'overlap'; asked: string; saved: string }
/** Answered next to the post by create and edit, only when something was adjusted. */
export interface EventTimeAdjusted { start: EventClockAdjustment | null; end: EventClockAdjustment | null }

/** A zone as the node describes it: its id, its words ("Lagos time") and its offset from UTC now, in minutes. */
export interface EventZone { tz: string; label: string; offsetMinutes: number }

/** The zone a pin is in, looked up offline by the node. */
export async function getEventZone(lat: number, lng: number): Promise<EventZone> {
    return request('GET', `/api/events/zone?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`);
}

/** Every zone this node accepts, for the form's picker. */
export async function getEventZones(): Promise<{ zones: EventZone[] }> {
    return request('GET', '/api/events/zones');
}

// ===================== MARKETPLACE TRANSACTIONS =====================

/**
 * Accept an Offer. A listing priced per week or per month is taken up as a standing deal (DESIGN-standing-deals-fable §2.2):
 * `standing` carries the payer's signed authorisation (signStandingStart) and no hours.
 */
/**
 * Take up an Offer. A listing priced for each one (DESIGN-per-item-price-fable.md §3) is taken up for `hours` of them, or all of
 * them, with the total the box showed (`item`: core itemTakeUpBox's send); the node refuses any other figure, and holds nothing.
 */
export async function acceptMarketplacePost(
    postId: string, buyerPublicKey: string, hours?: number, standing?: StandingStartBody,
    item?: { itemOption: 'each' | 'lot'; expect_c: number },
): Promise<{ success: boolean; transaction: MarketplaceTransaction }> {
    return request('POST', '/api/marketplace/posts/accept', standing ? { postId, buyerPublicKey, standing }
        : item ? { postId, buyerPublicKey, hours, itemOption: item.itemOption, expect_c: item.expect_c }
        : { postId, buyerPublicKey, hours });
}

/**
 * "Pay now" (stall slice 6): a member takes up an Offer priced for each one and pays its seller at once (POST
 * /api/marketplace/posts/pay-now, #3420). The body is core takeUpBody: the accept route's own fields and a retry id, no key
 * (the member is the signer). Always 200 once Beans are held, `released` saying whether it was paid (core payNowAnswerOf);
 * a refusal throws with its code.
 */
export async function payNowMarketplacePost(body: TakeUpBody): Promise<{ success: boolean; released: boolean; replay?: boolean; error?: string }> {
    return request('POST', '/api/marketplace/posts/pay-now', body);
}

/**
 * The payer's standing authorisation for the community this web app talks to (§6), signed by core's builder: the host is
 * the one every request here is signed for, and the bytes are 0xFF and the text, as every member statement's.
 */
export async function signStandingStart(fields: StandingAuthorisationFields): Promise<StandingStartBody> {
    const identity = await loadIdentity();
    if (!identity?.privateKey) throw new Error('Cannot sign a standing deal: this browser holds no key');
    return signStandingAuthorisation(nodeAddress(), fields, memberSigner(identity.privateKey));
}

/** Stop a standing deal (either side, §1.3): the period under way is still paid, and nothing more is held. */
export async function stopStandingDeal(standingId: string): Promise<{ success: boolean }> {
    return request('POST', `/api/marketplace/standing/${encodeURIComponent(standingId)}/stop`, {});
}

/**
 * A short week (DESIGN-getting-paid-fable §3.1): the payee lowers one period alone, or the payer asks to pay less for it
 * (the node reads the side from the signer). `changeId` is the app's UUID (core standingChangeId), the same on a retry.
 */
export async function lowerStandingPeriod(standingId: string, changeId: string, periodNo: number, beans_c: number): Promise<{ success: boolean }> {
    return request('POST', `/api/marketplace/standing/${encodeURIComponent(standingId)}/lower`, { id: changeId, periodNo, beans_c });
}

/** The payee answers the payer's open ask: yes, that period costs what was asked; no, it stays as it was. */
export async function answerStandingAsk(standingId: string, changeId: string, yes: boolean): Promise<{ success: boolean }> {
    return request('POST', `/api/marketplace/standing/${encodeURIComponent(standingId)}/lower/${encodeURIComponent(changeId)}/answer`, { yes });
}

/** The payer takes their open ask back: nothing changes. */
export async function withdrawStandingAsk(standingId: string, changeId: string): Promise<{ success: boolean }> {
    return request('POST', `/api/marketplace/standing/${encodeURIComponent(standingId)}/lower/${encodeURIComponent(changeId)}/withdraw`, {});
}

// ===================== BILLS (DESIGN-getting-paid-fable §4; server routes/bills.ts) =====================

/** The signer's bills: those waiting on them (`toPay`) and those they sent (`sent`), newest first. */
export async function getBills(): Promise<{ toPay: BillView[]; sent: BillView[] }> {
    return request('GET', '/api/bills');
}

/** Pay one, at once and for good. `requestId` (core billPayRequestFor) is the same on a retry, so it is never paid twice. */
export async function payBill(billId: string, requestId: string): Promise<{ success: boolean; bill: BillView; transactionId: string }> {
    return request('POST', `/api/bills/${encodeURIComponent(billId)}/pay`, { requestId });
}

/** Decline one, quietly: its sender is not told. */
export async function declineBill(billId: string): Promise<{ success: boolean; bill: BillView }> {
    return request('POST', `/api/bills/${encodeURIComponent(billId)}/decline`, {});
}

/** The sender takes back one not paid. */
export async function withdrawBill(billId: string): Promise<{ success: boolean; bill: BillView }> {
    return request('POST', `/api/bills/${encodeURIComponent(billId)}/withdraw`, {});
}

/** Report a bill to the community's owners, with the reason picked: the node declines it and names its sender. */
export async function reportBill(billId: string, reason: string): Promise<{ success: boolean }> {
    return request('POST', '/api/reports', { reason, targetBillId: billId });
}

export async function requestMarketplacePost(
    postId: string, buyerPublicKey: string, hours?: number
): Promise<{ success: boolean; transaction: MarketplaceTransaction }> {
    return request('POST', '/api/marketplace/posts/request', { postId, buyerPublicKey, hours });
}

/**
 * The code beside an accept or a request refused because the member already has a deal under way on that listing, asked
 * for or held in trust (the node's apps/server engine/escrow.ts DEAL_OPEN_CODE). Its sentence is the member's language and
 * is never read.
 */
export const DEAL_OPEN_CODE = 'deal_open';

/** The member's deal under way that a refused accept or request names (`{}` when the node named none), or null for any other refusal. */
export function openDealIn(e: unknown): { transactionId?: string } | null {
    const err = (e ?? {}) as { code?: unknown; transactionId?: unknown };
    if (err.code !== DEAL_OPEN_CODE) return null;
    return typeof err.transactionId === 'string' ? { transactionId: err.transactionId } : {};
}

/** Approve a request. On a Need priced per week or per month the author pays: `standing` is their signed authorisation (§4). */
export async function approveMarketplaceRequest(
    transactionId: string, authorPublicKey: string, standing?: StandingStartBody,
): Promise<{ success: boolean; transaction: MarketplaceTransaction }> {
    return request('POST', '/api/marketplace/transactions/approve', standing ? { transactionId, authorPublicKey, standing } : { transactionId, authorPublicKey });
}

export async function rejectMarketplaceRequest(
    transactionId: string, authorPublicKey: string
): Promise<{ success: boolean }> {
    return request('POST', '/api/marketplace/transactions/reject', { transactionId, authorPublicKey });
}

export async function cancelMarketplaceRequest(
    transactionId: string, requesterPublicKey: string
): Promise<{ success: boolean }> {
    // The node reads the one who asked as `buyerPublicKey`, whichever side they are (the engine checks the role): the
    // borrower on a lendable Offer, the helper on a Need.
    return request('POST', '/api/marketplace/transactions/cancel-request', { transactionId, buyerPublicKey: requesterPublicKey });
}

export async function completeMarketplaceTransaction(
    transactionId: string, confirmerPublicKey: string, finalHours?: number
): Promise<{ success: boolean; transaction: MarketplaceTransaction }> {
    return request('POST', '/api/marketplace/transactions/complete', { transactionId, confirmerPublicKey, finalHours });
}

export async function cancelMarketplaceTransaction(
    transactionId: string, cancellerPublicKey: string
): Promise<{ success: boolean; transaction: MarketplaceTransaction }> {
    return request('POST', '/api/marketplace/transactions/cancel', { transactionId, cancellerPublicKey });
}

export async function pauseMarketplacePost(
    postId: string, authorPublicKey: string
): Promise<{ success: boolean }> {
    const answer = await request<{ success: boolean }>('POST', '/api/marketplace/posts/pause', { postId, authorPublicKey });
    onGlobalCopy((copy, identity) => copy.tendCopies(identity));
    return answer;
}

export async function resumeMarketplacePost(
    postId: string, authorPublicKey: string
): Promise<{ success: boolean }> {
    const answer = await request<{ success: boolean }>('POST', '/api/marketplace/posts/resume', { postId, authorPublicKey });
    onGlobalCopy((copy, identity) => copy.tendCopies(identity));
    return answer;
}

/** Pins a public post for 1, 3 or 7 days (DESIGN-pinning-fable §2): an owner or admin role is required. */
export async function pinMarketplacePost(
    postId: string, days: PinDays
): Promise<{ success: boolean; postId: string; pinnedUntil: string | null; pinnedAt: string | null }> {
    return request('POST', `/api/marketplace/posts/${encodeURIComponent(postId)}/pin`, { days });
}

/** Takes a pin off a post: an owner, admin, or the post's author. */
export async function unpinMarketplacePost(
    postId: string
): Promise<{ success: boolean; postId: string; pinnedUntil: null; pinnedAt: null }> {
    return request('POST', `/api/marketplace/posts/${encodeURIComponent(postId)}/unpin`, {});
}

/** Newest first; the node answers 50 when no `limit` is given, and at most 200 a page. */
export async function getMyMarketplaceTransactions(
    publicKey: string, status?: string, limit?: number, offset?: number, signal?: AbortSignal
): Promise<MarketplaceTransaction[]> {
    const params = new URLSearchParams({ publicKey });
    if (status) params.set('status', status);
    if (limit) params.set('limit', String(limit));
    if (offset) params.set('offset', String(offset));
    return request('GET', `/api/marketplace/transactions?${params}`, undefined, signal);
}

// ===================== RATINGS =====================

export interface Rating {
    id: string;
    targetPubkey: string;
    raterPubkey: string;
    stars: number;
    comment: string;
    role: 'provider' | 'receiver';
    transactionId: string;
    createdAt: string;
    // Present on "reviews given" results (who the review was about) — populated server-side
    target_callsign?: string;
    target_avatar?: string | null;
}

export async function submitRating(raterPubkey: string, targetPubkey: string, stars: number, comment: string, transactionId: string): Promise<{ success: boolean; rating: Rating }> {
    return request('POST', '/api/ratings', { raterPubkey, targetPubkey, stars, comment, transactionId });
}

export async function getMemberRatings(publicKey: string): Promise<{ ratings: Rating[]; average: number; count: number; asProvider: { average: number; count: number }; asReceiver: { average: number; count: number } }> {
    return request('GET', `/api/ratings/${publicKey}`);
}

export async function getRatingsGiven(publicKey: string): Promise<{ ratings: Rating[] }> {
    return request('GET', `/api/ratings/${publicKey}?direction=given`);
}

/**
 * "Tell me when a community starts near here" on the global node (`POST /api/global/watches`): a member's, signed; the
 * node keeps the ~10 km cell, never the exact point, so that cell is all that is sent (@beanpool/core roundPointToArea,
 * the node's own rule), its longitude wrapped first: Home's point can be a Distance centre past the date line, which the
 * node refuses (listings-near.ts wrapLng). The phone's is utils/community-directory.ts watchPlace.
 */
export async function watchPlace(lat: number, lng: number, opts: { wouldHelp?: boolean } = {}): Promise<{ success: boolean }> {
    return request('POST', '/api/global/watches', { ...roundPointToArea(lat, wrapLng(lng)), ...opts });
}

/** "I'm starting one here", on or off, by someone in the place circle: the answer is the card as it now stands. */
export async function setCircleStarting(id: string, starting: boolean): Promise<CircleCard> {
    return (await request<{ circle: CircleCard }>('POST', `/api/global/circles/${encodeURIComponent(id)}/starting`, { starting })).circle;
}

/** The Find card's read, for the empty Market: the waiting count and the member's own circle, from their own area. */
export async function getFindCard(): Promise<{ demand?: CircleDemand | null; circle?: (CircleCard & { id: string }) | null }> {
    return request('GET', '/api/global/home');
}

// ===================== REPORTS =====================

export async function reportAbuse(reporterPubkey: string, targetPubkey: string, reason: string, targetPostId?: string, targetPulseItemId?: string): Promise<{ success: boolean }> {
    return request('POST', '/api/reports', { reporterPubkey, targetPubkey, reason, targetPostId, targetPulseItemId });
}

// ===================== BLOCKS =====================

/**
 * The signed member's own block list, kept by the community for their account (GET /api/blocks): the keys they blocked,
 * oldest first, and the most they may block. The node reads and changes only the signer's own; nobody else's is ever
 * read or named.
 */
export interface BlockList {
    blocked: { publicKey: string; blockedAt: string }[];
    max: number;
}

export async function getBlockList(): Promise<BlockList> {
    return request('GET', '/api/blocks');
}

/**
 * Blocks one key, or several (the one-time move of a list this browser kept); all of them or, refused, none. Of several,
 * the node takes only the keys it has a row for, and counts the rest in `skipped`.
 */
export async function addToBlockList(keys: string | string[]): Promise<BlockList & { added: string[]; skipped?: number }> {
    return request('POST', '/api/blocks', Array.isArray(keys) ? { targetPubkeys: keys } : { targetPubkey: keys });
}

export async function removeFromBlockList(key: string): Promise<BlockList & { removed: boolean }> {
    return request('POST', '/api/blocks/remove', { targetPubkey: key });
}

export async function clearBlockList(): Promise<BlockList & { removed: number }> {
    return request('POST', '/api/blocks/clear', {});
}

// ===================== FRIENDS =====================

export interface FriendEntry {
    publicKey: string;
    callsign: string;
    addedAt: string;
    isGuardian: boolean;
    avatarUrl?: string | null;
}

export async function getFriends(publicKey: string, signal?: AbortSignal): Promise<FriendEntry[]> {
    return request('GET', `/api/friends/${publicKey}`, undefined, signal);
}

export async function addFriendApi(ownerPubkey: string, friendPubkey: string): Promise<{ success: boolean; friend: FriendEntry }> {
    return request('POST', '/api/friends/add', { ownerPubkey, friendPubkey });
}

export async function removeFriendApi(ownerPubkey: string, friendPubkey: string): Promise<{ success: boolean }> {
    return request('POST', '/api/friends/remove', { ownerPubkey, friendPubkey });
}

/** Someone who added you lately and whom you haven't added back (GET /api/friends/added-you, your own only). */
export interface AddedYou {
    publicKey: string;
    callsign: string;
    avatarUrl: string | null;
    addedAt: string;
}

/** Who added you lately: newest first, at most 20, and how many more (server engine/friends-added-you.ts). */
export async function getAddedYou(): Promise<{ addedYou: AddedYou[]; more: number }> {
    return request('GET', '/api/friends/added-you');
}



// ===================== MEMBERS =====================

export interface MemberSummary {
    publicKey: string;
    callsign: string;
    joinedAt: string;
}

export async function getAllMembers(): Promise<MemberSummary[]> {
    return request('GET', '/api/members');
}

/**
 * A member's card as the directory's small forms answer it (`GET /api/members?keys=|q=|lat&lng&limit=`): what the
 * whole directory gives each member, and `distanceKm` on the nearest-first form (whole km, null for no area).
 */
export interface MemberCard {
    publicKey: string;
    callsign: string;
    joinedAt: string;
    nodeRole?: string | null;
    avatarUrl?: string | null;
    profileUpdatedAt?: string | null;
    earnedCredit_c?: number;
    archetype?: string | null;
    distanceKm?: number | null;
}

/** One of the directory's small forms (lib/members-on-demand.ts builds the path), signed as every read is. */
export async function getMemberCards(path: string, signal?: AbortSignal): Promise<MemberCard[]> {
    return request('GET', path, undefined, signal);
}

// ===================== FEDERATION =====================

export interface NodeInfo {
    name: string;
    memberCount: number;
    postCount: number;
    peerNodes: { callsign: string; publicUrl: string | null }[];
}

/** Fetch node info from a remote node */
export async function getNodeInfo(baseUrl: string): Promise<NodeInfo> {
    await refuseIfNodeTooOld(baseUrl);
    const res = await fetch(`${baseUrl}/api/node/info`);
    if (!res.ok) throw new Error(`Failed to fetch node info from ${baseUrl}`);
    return res.json();
}

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

/** Fetch marketplace posts from a remote node (cached in sessionStorage for 5 min) */
export async function getRemotePosts(baseUrl: string, filters?: { type?: string; category?: string }): Promise<MarketplacePost[]> {
    const cacheKey = `bp_remote_posts_${baseUrl}`;
    const cached = sessionStorage.getItem(cacheKey);
    if (cached) {
        const { data, ts } = JSON.parse(cached);
        if (Date.now() - ts < CACHE_TTL_MS) return data;
    }

    const params = new URLSearchParams();
    if (filters?.type) params.set('type', filters.type);
    if (filters?.category) params.set('category', filters.category);
    const qs = params.toString() ? `?${params}` : '';

    // One 5-second limit for the version check and the read together (lib/node-version-gate.ts).
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    let res;
    try {
        await refuseIfNodeTooOld(baseUrl, controller.signal);
        res = await fetch(`${baseUrl}/api/marketplace/posts${qs}`, { signal: controller.signal });
    } finally {
        clearTimeout(timeoutId);
    }
    
    if (!res.ok) throw new Error(`Failed to fetch posts from ${baseUrl}`);
    const data = await res.json();

    try {
        sessionStorage.setItem(cacheKey, JSON.stringify({ data, ts: Date.now() }));
    } catch { /* sessionStorage might be full */ }

    return data;
}

/** Send a credit transfer to a remote node's ledger */
// A2-7 (PWA-3): remote peer URLs come from the server-supplied federation peer
// list, so a malicious node could point a money/message call at an arbitrary
// endpoint. Require https:// before sending anything sensitive there. (Full
// hardening — routing these through the signed request() path + a peer allowlist —
// is tracked; this closes the cleartext/arbitrary-scheme redirect.)
function assertHttpsPeerUrl(url: string): void {
    let u: URL;
    try { u = new URL(url); } catch { throw new Error('Invalid peer node URL'); }
    if (u.protocol !== 'https:') throw new Error('Refusing to contact a non-HTTPS peer node');
}

export async function sendRemoteTransfer(
    baseUrl: string, from: string, to: string, amount_c: number, memo: string
): Promise<{ success: boolean; transaction: Transaction }> {
    assertHttpsPeerUrl(baseUrl);
    await refuseIfNodeTooOld(baseUrl);
    const res = await writeSaid(fetch(`${baseUrl}/api/ledger/transfer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to, amount_c, memo }),
    }));
    if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Transfer failed' }));
        throw new Error(err.error || 'Remote transfer failed');
    }
    return res.json();
}

// REMOVED (#109): sendFederationMessage() posted to /api/federation/relay-message on
// both the peer and this node, an unauthenticated stub the server kept commented out,
// so the call could only ever fail. The server has deleted that route since (X7), with
// the libp2p relay the send route used to fire. A line to someone in another community
// goes through the mailbox (POST /api/mail/send, over signed HTTPS between the two
// servers): this app sends there from lib/outside-mail.ts (OutsideChats, AddressCardPanel).

/** Check balance on a remote node */
export async function getRemoteBalance(baseUrl: string, publicKey: string): Promise<BalanceInfo> {
    await refuseIfNodeTooOld(baseUrl);
    const res = await fetch(`${baseUrl}/api/ledger/balance/${encodeURIComponent(publicKey)}`);
    if (!res.ok) throw new Error(`Failed to fetch balance from ${baseUrl}`);
    return res.json();
}

// ===================== COMMUNITY COMMONS =====================

export interface CommunityProject {
    id: string;
    title: string;
    description: string;
    proposerPubkey: string;
    proposerCallsign: string;
    requestedAmount: number;
    status: 'proposed' | 'active' | 'funded' | 'rejected' | 'completed';
    createdAt: string;
    fundedAt?: string;
}

/** The Commons pot, whole hundredths of a Bean. */
export async function getCommonsBalance(): Promise<{ balance_c: number }> {
    return request('GET', '/api/commons/balance');
}

export async function getCommonsProjects(): Promise<{ projects: CommunityProject[] }> {
    return request('GET', '/api/commons/projects');
}

export async function deleteCommunityProject(proposerPubkey: string, projectId: string): Promise<{ success: boolean }> {
    return request('POST', '/api/commons/projects/delete', { proposerPubkey, projectId });
}

// ===================== COMMUNITY DECISIONS (§3.2–§3.8) =====================

export type DecisionTouch = 'member' | 'pool';
export type DecisionFranchise = '1m1v' | 'quadratic_trade';
export type DecisionStatus =
    | 'open'
    | 'passed'
    | 'failed'
    | 'unresolved'
    | 'passed_queued_for_funds'
    | 'execution_pending_grace'
    | 'execution_blocked'
    | 'execution_void'
    | 'executed'
    | 'admin_halted';

export type DecisionEffect =
    | 'suspend_member'
    | 'unsuspend_member'
    | 'freeze_credit'
    | 'unfreeze_credit'
    | 'remove_lead_keeper'
    | 'reinstate_member'
    /**
     * "Keep this suspension?": opened by the node when an admin suspended someone before removal by vote S2 (an admin's
     * pause now opens a remove_member vote, lib/decision-card.ts isPauseVote), and still the record of a pause where formal
     * Decisions are off. Never proposed by a member.
     */
    | 'keep_suspension'
    | 'remove_member'
    | 'grant_enterprise'
    | 'grant_hardship'
    | 'write_off_deficit';

export interface Decision {
    id: string;
    authorPubkey: string;
    title: string;
    description: string;
    touches: DecisionTouch;
    effect: DecisionEffect;
    subject: string | null;
    params: any | null;
    franchise: DecisionFranchise;
    status: DecisionStatus;
    opensAt: string;
    closesAt: string;
    gracePeriodEndsAt: string | null;
    createdAt: string;
    executedAt: string | null;
    executionError: string | null;
    executionReason: string | null;
    adminHaltedAt: string | null;
    adminHaltReason: string | null;
    updatedAt: string;
    /** A vote on removing a member: the member's own reply to its case, and when they wrote it (null until they do). */
    subjectReply?: string | null;
    subjectRepliedAt?: string | null;
    /** A vote on removing a member whose case an admin hid as shown to be false: when, and their public reason. */
    caseHiddenAt?: string | null;
    caseHiddenReason?: string | null;
    /** A vote on removing a member whose reply an admin took down: when, and their public reason (the reply itself is gone). */
    replyHiddenAt?: string | null;
    replyHiddenReason?: string | null;
    /**
     * A pause's own vote too few members could vote on, which an owner decided (removal by vote S6): when, the owner's public
     * reason (null once an admin has hidden the case: it may repeat the accusation), and when the vote closed with it carried
     * out (null if enough members voted by then, and they decided).
     */
    ownerDecidedAt?: string | null;
    ownerDecidedReason?: string | null;
    ownerDecisionCarriedAt?: string | null;
    /** A vote on removing a member: who brought it, by name (absent from a node from before). */
    proposer?: RemovalProposer;
}

/**
 * Who brought a vote on removing a member, as the node names them (removal by vote, Amendment A point 3): an admin who
 * paused them, an owner who did with the server's password (no name), or a member who proposed it before proposing one
 * closed. `name` is null when the node can't know it.
 */
export interface RemovalProposer {
    kind: 'admin' | 'owner' | 'password' | 'member';
    name: string | null;
}

export interface DecisionTally {
    decisionId: string;
    status: DecisionStatus;
    totalVoters: number;
    /** Members who could vote on this Decision and were active in the last 30 days: the turnout base. */
    electorate: number;
    /** Share of the electorate that must vote: 0.30, or 0.25 to remove a member. */
    quorumRatio: number;
    quorumRequired: number;
    quorumMet: boolean;
    yesWeight: number;
    noWeight: number;
    totalWeight: number;
    supportRatio: number;
    thresholdRequired: number;
    passed: boolean;
    /** A vote on removing a member: the fewest Yes votes that remove them, whatever the share (3; absent from a node from before). */
    minYes?: number;
    /** A pause's own vote fewer than 3 members could vote on, so its quorum can't be met: an owner may decide it. */
    tooFewToVote?: boolean;
    /**
     * A vote a drawn jury decides (removal jury J1): while it is open the node sends `turnout` and none of the split
     * (yesWeight, noWeight, totalWeight, supportRatio, passed are absent then), so the card counts jurors (J2a, J3).
     */
    decider?: 'jury';
    turnout?: JuryTurnout;
}

export interface DecisionWithTally extends Decision {
    tally: DecisionTally;
    /** The signed caller's own vote on this Decision; null when they haven't voted. Never anyone else's. */
    myVote?: OwnDecisionVote | null;
}

/**
 * The signer's standing for votes on community money: voice credits = the number the node checks a vote's
 * cost against (qualified value of completed trades). A fresh allowance on each pool Decision.
 */
export interface MyPoolVoting {
    voiceCredits: number;
    hasCompletedTrade: boolean;
}

/** canPropose: whether the signer may propose (a completed trade, or a node admin), per the node's own rule. */
export async function getDecisions(status?: DecisionStatus): Promise<{ decisions: DecisionWithTally[]; myPoolVoting: MyPoolVoting | null; canPropose?: boolean | null }> {
    return request('GET', `/api/commons/decisions${status ? `?status=${encodeURIComponent(status)}` : ''}`);
}

/** Totals and the signer's own vote only: ballots are secret, the node never says who voted how. */
export async function getDecision(id: string): Promise<{ decision: Decision; tally: DecisionTally; myVote?: OwnDecisionVote | null }> {
    return request('GET', `/api/commons/decisions/${encodeURIComponent(id)}`);
}

export async function createDecision(options: {
    authorPubkey: string;
    title: string;
    description: string;
    touches: DecisionTouch;
    effect: DecisionEffect;
    subject?: string | null;
    params?: any;
    closesAt?: string;
}): Promise<{ success: boolean; decision: Decision }> {
    return request('POST', '/api/commons/decisions', options);
}

export async function castDecisionVote(decisionId: string, options: {
    voterPubkey: string;
    support: boolean;
    voteCount?: number;
    signature?: string;
}): Promise<{ success: boolean; creditsUsed: number }> {
    return request('POST', `/api/commons/decisions/${encodeURIComponent(decisionId)}/vote`, options);
}

/**
 * The member a vote on removing them is about replies to its case (removal by vote, Amendment A point 2): their words,
 * shown beside the case to everyone who reads the vote. Signed; the node takes it from them alone, while the vote is open.
 */
export async function replyToRemovalCase(decisionId: string, reply: string): Promise<{ success: boolean }> {
    return request('POST', `/api/commons/decisions/${encodeURIComponent(decisionId)}/reply`, { reply });
}

/**
 * The member a vote on removing them is about reports its case as a false accusation (Amendment A point 4): a report about
 * whoever brought it, for the admins and owners. Signed; the node takes it from that member alone.
 */
export async function reportRemovalCase(decisionId: string): Promise<{ success: boolean; duplicate?: boolean }> {
    return request('POST', `/api/commons/decisions/${encodeURIComponent(decisionId)}/report`, {});
}

/**
 * The jury of a vote a jury decides (removal jury, GET …/jury): its pool, the draw's facts and the signer's own seat, and
 * after close who voted and who didn't serve. Signed: the node answers members only. Null for a vote no jury decides.
 */
export async function getDecisionJury(decisionId: string): Promise<ServedJury | null> {
    try {
        const res = await request<{ jury: ServedJury | null }>('GET', `/api/commons/decisions/${encodeURIComponent(decisionId)}/jury`);
        return res.jury ?? null;
    } catch (e) {
        if (isRouteMissing(e)) return null;
        throw e;
    }
}

/** A seated juror's answer to their seat (J2b): Serve, or Step aside (no reason asked). The node answers with their jury read. */
export async function answerJurySeat(decisionId: string, answer: 'serve' | 'step_aside'): Promise<{ success: boolean; jury: ServedJury | null }> {
    return request('POST', `/api/commons/decisions/${encodeURIComponent(decisionId)}/jury/answer`, { answer });
}

// ===================== COMMUNITY TREASURIES =====================
// A treasury is a real member account (the Commons' trading face for an enterprise, e.g. the eggs).
export interface Treasury {
    publicKey: string;
    name: string;
    callsign?: string;
    avatar?: string | null;
    avatarUrl?: string | null;
    balance_c: number;
    creditLine_c: number;
    floor_c?: number;
    usableFloor_c?: number;
    liveOffers: number;
    earnedSurplus_c?: number;
    workingCapitalCeiling_c?: number | null;
    purpose?: string | null;
    description?: string | null;
    goalAmount_c?: number | null;
    currentAmount_c?: number | null;
    deadlineAt?: string | null;
    /** When the node gave a project's backers their Beans back, its goal not reached a week after its end date; else null. */
    pledgesReturnedAt?: string | null;
    lifecycle?: string;
    status?: 'active' | 'winding_up' | 'completed' | string;
    paused?: boolean;
    pausedAt?: string | null;
    pausedBy?: string | null;
    pausedFloorSnapshot_c?: number | null;
    pauseExpiresAt?: string | null;
    pauseDaysRemaining?: number | null;
    pauseExpiringSoon?: boolean;
    pauseWarning?: string | null;
    windUpInitiatedAt?: string | null;
    windUpInitiatedBy?: string | null;
    windUpFinalisedAt?: string | null;
    windUpGraceEndsAt?: string | null;
    lat?: number | null;
    lng?: number | null;
    locationAuthSigner?: string | null;
    locationUpdatedAt?: string | null;
    keepers?: Array<{ pubkey?: string; publicKey?: string; callsign: string; role?: string; avatarUrl?: string | null; grantedAt?: string | null; suspended?: boolean }>;
    /**
     * Present only when this enterprise is a federation link (#143 step 3), absent for an ordinary one.
     *
     * `energyBalance` is NOT part of `balance` and the two must never be added: balance is real beans the
     * keeper can commission with, energyBalance is the `bridge_<peer>` tab between the two communities and
     * cannot be spent at all.
     */
    link?: {
        peerId: string;
        energyBalance: number;
        commissionCeiling: number;
        /**
         * `ceiling − energyBalance`, floored at 0 (#143 step 5) — what may actually be commissioned now.
         *
         * NOT the same as the ceiling, and the card must show this one: a ceiling of 0 still permits calling in
         * credit the community is owed. Server-computed so it cannot disagree with the route that enforces it.
         * Optional because a node deployed before step 5 does not send it.
         */
        commissionAllowance?: number;
    } | null;
}

export interface EnterpriseLedgerEntry {
    id: string;
    timestamp: string;
    direction: 'income' | 'spend';
    amount_c: number;
    fee_c: number;
    netAmount: number;
    counterparty: string;
    counterpartyName: string;
    memo: string;
    /** What the page says of the line (core enterpriseRowName), as this reader may know it. */
    row?: EnterpriseRowFacts;
    runningBalance: number;
    authSigner: string | null;
}

export interface EnterpriseLedgerSummary {
    totalIncome: number;
    totalSpend: number;
    netChange: number;
    startingBalance: number;
    endingBalance: number;
    transactionCount: number;
}

export interface EnterpriseLedgerResponse {
    enterprise: {
        publicKey: string;
        name: string;
        purpose: string | null;
        status: string;
        paused: boolean;
        balance_c: number;
    };
    period: {
        since: string | null;
        until: string | null;
    };
    summary: EnterpriseLedgerSummary;
    entries: EnterpriseLedgerEntry[];
}

export interface EnterpriseStatus {
    publicKey: string;
    name: string;
    paused: boolean;
    status: string;
}

export async function getEnterpriseStatuses(): Promise<{ enterprises: EnterpriseStatus[] }> {
    return request('GET', '/api/enterprises/statuses');
}

export interface EnterpriseMapPin {
    publicKey: string;
    name: string;
    callsign: string;
    avatar: string | null;
    avatarUrl?: string | null;
    purpose?: string | null;
    lat: number;
    lng: number;
    locationAuthSigner?: string | null;
    locationUpdatedAt?: string | null;
    paused: boolean;
    status: string;
}

export async function getEnterpriseMapPins(): Promise<{ enterprises: EnterpriseMapPin[] }> {
    return request('GET', '/api/enterprises/map');
}

export async function getTreasuries(): Promise<{ treasuries: Treasury[] }> {
    return request('GET', '/api/treasuries');
}

export async function getTreasury(publicKey: string): Promise<any> {
    return request('GET', `/api/treasury/${encodeURIComponent(publicKey)}`);
}

// Enterprise Season / Lifecycle API (docs/the-commons.md §2.2)
export async function pauseEnterprise(treasury: string): Promise<{ success: boolean; paused: boolean; pausedAt: string; pausedFloorSnapshot?: number; alreadyPaused?: boolean }> {
    return request('POST', `/api/enterprise/${encodeURIComponent(treasury)}/pause`);
}

export async function resumeEnterprise(treasury: string): Promise<{ success: boolean; paused: boolean; alreadyActive?: boolean }> {
    return request('POST', `/api/enterprise/${encodeURIComponent(treasury)}/resume`);
}

export async function initiateWindUp(treasury: string): Promise<{ success: boolean; status: string; initiatedAt: string; initiatedBy: string; graceEndsAt: string; alreadyInitiated?: boolean }> {
    return request('POST', `/api/enterprise/${encodeURIComponent(treasury)}/wind-up/initiate`);
}

export async function cancelWindUp(treasury: string): Promise<{ success: boolean; status: string }> {
    return request('POST', `/api/enterprise/${encodeURIComponent(treasury)}/wind-up/cancel`);
}

export async function finaliseWindUp(treasury: string): Promise<{ success: boolean; status: string; finalisedAt: string; sweptAmount: number; alreadyCompleted?: boolean }> {
    return request('POST', `/api/enterprise/${encodeURIComponent(treasury)}/wind-up/finalise`);
}

// Enterprise map pin (docs/the-commons.md §2.2). Keeper route: the server takes the actor from the signature only.
export interface EnterpriseLocationResponse {
    success: boolean;
    lat: number | null;
    lng: number | null;
    locationAuthSigner?: string | null;
    locationUpdatedAt?: string | null;
}

export async function setEnterpriseLocation(treasury: string, location: { lat: number; lng: number }): Promise<EnterpriseLocationResponse> {
    return request('POST', `/api/enterprise/${encodeURIComponent(treasury)}/location`, { lat: location.lat, lng: location.lng });
}

export async function clearEnterpriseLocation(treasury: string): Promise<EnterpriseLocationResponse> {
    return request('DELETE', `/api/enterprise/${encodeURIComponent(treasury)}/location`);
}

// An enterprise's face and shop, by its keepers (DESIGN-shops-round3-enterprise-shopfront-fable.md §4; routes/treasury.ts
// profileHandler, routes/shops.ts). The node says why it refuses, in a sentence with a code; `request` throws it as said.

/** Its name and purpose (the lead's), About and logo (any keeper's); only the fields sent change. */
export async function changeEnterpriseFace(treasury: string, changes: { name?: string; purpose?: string; about?: string; avatar?: string }): Promise<{ success: boolean; name: string; purpose: string | null; about: string | null; avatarUrl?: string | null }> {
    return request('PUT', `/api/treasury/${encodeURIComponent(treasury)}/profile`, changes);
}

/**
 * Its shop's kind, how it deals and its banner photo (a picture, or null to take it down); opens the shop when it has none
 * (an empty change opens it as it is).
 */
export async function changeEnterpriseShop(treasury: string, changes: { kind?: string | null; howToDeal?: string | null; photo?: string | null }): Promise<{ success: boolean; shop: any }> {
    return request('PUT', `/api/treasury/${encodeURIComponent(treasury)}/shop`, changes);
}

/** Puts its live Offers in its shop ("Add my live Offers"), so they can be featured. */
export async function addEnterpriseShopOffers(treasury: string, postIds: string[]): Promise<{ success: boolean; added: unknown }> {
    return request('POST', `/api/treasury/${encodeURIComponent(treasury)}/shop/offers`, { postIds });
}

/** One of a shop's Offers on its shelf, or taken off it: by its author or a keeper of the enterprise that posted it; six at most. */
export async function featureOffer(postId: string, featured: boolean): Promise<{ success: boolean; postId: string; featuredAt: string | null }> {
    return request('PUT', `/api/marketplace/posts/${encodeURIComponent(postId)}/feature`, { featured });
}

export async function getEnterpriseLedger(treasury: string, opts?: { since?: string; until?: string; limit?: number }): Promise<EnterpriseLedgerResponse> {
    const params = new URLSearchParams();
    if (opts?.since) params.set('since', opts.since);
    if (opts?.until) params.set('until', opts.until);
    if (opts?.limit) params.set('limit', String(opts.limit));
    const qs = params.toString();
    return request('GET', `/api/enterprise/${encodeURIComponent(treasury)}/ledger${qs ? `?${qs}` : ''}`);
}

export async function treasuryPledge(treasury: string, amount_c: number, memo?: string): Promise<{ success: boolean; txId: string }> {
    return request('POST', `/api/treasury/${encodeURIComponent(treasury)}/pledge`, { amount_c, memo });
}

export async function createEnterprise(data: {
    name: string;
    avatar?: string;
    photos?: string[];
    purpose?: string;
    description?: string;
    goalAmount_c?: number | null;
    deadlineAt?: string | null;
    lifecycle?: 'ongoing' | 'bounded';
    creditLine_c?: number;
    workingCapitalCeiling_c?: number | null;
}): Promise<any> {
    return request('POST', '/api/treasury', data);
}

let maxProjectDaysRead: Promise<number | null> | null = null;

/**
 * The most days ahead a project in this community may end (its owners' maxProjectExpiryDays, which
 * GET /api/crowdfund/projects carries beside the list, as the phone's sync reads it), asked once a page load and again
 * after a failure. Null when the node doesn't say: the form then offers core's DEFAULT_PROJECT_EXPIRY_DAYS, as the phone
 * does before its first sync, and the node's own check (routes/project-deadline.ts) still has the last word.
 */
export function getMaxProjectExpiryDays(): Promise<number | null> {
    maxProjectDaysRead ??= request<{ maxProjectExpiryDays?: unknown }>('GET', '/api/crowdfund/projects')
        .then((r) => {
            const days = Number(r?.maxProjectExpiryDays);
            return Number.isInteger(days) && days >= 1 ? days : null;
        })
        .catch(() => {
            maxProjectDaysRead = null;
            return null;
        });
    return maxProjectDaysRead;
}

export async function deleteCrowdfundProject(projectId: string, creatorPubkey?: string): Promise<{ success: boolean }> {
    return request('POST', '/api/crowdfund/projects/delete', { id: projectId, creatorPubkey });
}

// Operator actions — signed as the operator; the treasury id rides the URL path (so it clears the
// requireSignature spoof-guard, which pins body *pubkey fields to the signer). `photos`: JPEG data URLs, at most five
// (lib/photo-resize.ts), checked by the node as a member's own listing's are. An Offer priced `each` carries `unitsLeft`, how many,
// and `lot`, an optional price for all of them (core per-item-form), held by the node to a member's own listing's rules.
export async function treasuryPostOffer(treasury: string, body: { category: string; title: string; description?: string; price_c: number; priceType?: string; repeatable?: boolean; unitsLeft?: number; lot?: { price_c: number }; photos?: string[]; tags?: string[]; freeTags?: string[] }): Promise<{ success: boolean; post: any }> {
    return request('POST', `/api/treasury/${encodeURIComponent(treasury)}/offer`, body);
}
export async function treasuryPostNeed(treasury: string, body: { category: string; title: string; description?: string; price_c: number; priceType?: string; photos?: string[]; tags?: string[]; freeTags?: string[] }): Promise<{ success: boolean; post: any }> {
    return request('POST', `/api/treasury/${encodeURIComponent(treasury)}/need`, body);
}
/**
 * Host an event AS an enterprise ("Post as"). The enterprise is in the PATH, never the body: the node's
 * signature middleware refuses any body field ending in `publicKey` that is not the signer, so naming the
 * enterprise as `authorPublicKey` on /api/marketplace/posts fails with "Signature validation failed" before
 * the route runs. The node records the enterprise as the author and the signing keeper as created_by.
 */
export async function treasuryPostEvent(treasury: string, body: {
    title: string;
    description?: string;
    /** Absent for an online event, which has no pin. */
    lat?: number;
    lng?: number;
    photos?: string[];
    /** Each photo's focus, beside `photos` (@beanpool/core photo-focus.ts): sent only when the member set one; null clears it on an edit. */
    photoFocus?: Array<PhotoFocus | null> | null;
    tags?: string[];
    freeTags?: string[];
    /** ISO UTC. The end is optional; the node sets start + 2 hours. */
    eventStartAt: string;
    eventEndAt?: string;
    eventPlaceName?: string;
    eventPrivateNote?: string;
    eventHostLetsIn?: boolean;
    eventStartLocal?: string;
    eventEndLocal?: string;
    eventTz?: string;
    eventOnline?: boolean;
    eventLink?: string;
    eventRepeat?: RepeatPattern | null;
    eventRepeatUntil?: string | null;
    audienceScope?: 'public' | 'group';
    targetGroupId?: string;
}): Promise<{ success: boolean; post: MarketplacePost; eventTimeAdjusted?: EventTimeAdjusted }> {
    return request('POST', `/api/treasury/${encodeURIComponent(treasury)}/event`, body);
}
export async function treasuryApprove(treasury: string, transactionId: string): Promise<{ success: boolean }> {
    return request('POST', `/api/treasury/${encodeURIComponent(treasury)}/approve`, { transactionId });
}
export async function treasuryReject(treasury: string, transactionId: string): Promise<{ success: boolean }> {
    return request('POST', `/api/treasury/${encodeURIComponent(treasury)}/reject`, { transactionId });
}
export async function treasuryComplete(treasury: string, transactionId: string, hours?: number): Promise<{ success: boolean }> {
    return request('POST', `/api/treasury/${encodeURIComponent(treasury)}/complete`, { transactionId, hours });
}
/**
 * "Buy for {enterprise}" (stall slice 2): a keeper takes up a member's Offer priced for each one for the enterprise, which
 * the node holds and releases at once (POST /api/treasury/:treasury/take-up, slice 1). The body is core takeUpBody: the
 * member's own accept fields and a retry id, no key (the enterprise rides the path, the keeper is the signer). Always 200
 * once Beans are held, `released` saying whether it was paid (core takeUpAnswerOf); a refusal throws with its code.
 */
export async function treasuryTakeUp(treasury: string, body: TakeUpBody): Promise<{ success: boolean; released: boolean; replay?: boolean; error?: string }> {
    return request('POST', `/api/treasury/${encodeURIComponent(treasury)}/take-up`, body);
}
export async function treasurySweep(treasury: string, amount_c: number): Promise<{ success: boolean; swept_c: number; balance_c: number }> {
    return request('POST', `/api/treasury/${encodeURIComponent(treasury)}/sweep`, { amount_c });
}
export async function treasuryPledgeBacking(treasury: string, amount_c: number): Promise<{ success: boolean; pledge: any; floor_c: number; allowance_c: number; derivedAllowance_c: number; availableToBack_c: number }> {
    return request('POST', `/api/treasury/${encodeURIComponent(treasury)}/backing`, { amount_c });
}
export async function treasuryRelease(treasury: string, amount_c?: number): Promise<{ success: boolean; releasedAmount_c: number; remainingPledge_c: number; floor_c: number; allowance_c: number; derivedAllowance_c: number; availableToBack_c: number }> {
    return request('POST', `/api/treasury/${encodeURIComponent(treasury)}/release`, amount_c === undefined ? {} : { amount_c });
}
export async function getTreasuryPledges(treasury: string): Promise<{ pledges: any[]; floor_c: number; allowance_c: number; derivedAllowance_c: number; availableToBack_c: number | null }> {
    return request('GET', `/api/treasury/${encodeURIComponent(treasury)}/pledges`);
}

// Enterprise Keepers & Succession API (docs/the-commons.md §2.3, §2.4 Rule 3, §2.6)
export interface KeeperRequestItem {
    id: string;
    enterprisePubkey: string;
    memberPubkey: string;
    /** The pledge, whole hundredths of a Bean: the node's answer keeps this key (a listed deviation); the request body sends pledgedBacking_c. */
    pledgedBacking: number;
    status: 'pending' | 'approved' | 'declined';
    createdAt: string;
    decidedAt?: string | null;
    decidedBy?: string | null;
    callsign?: string;
    avatarUrl?: string | null;
    /** On a pending request, whether approving it would go through as far as the applicant's standing goes (null on a closed one): all the lead keeper learns of it. */
    canBackPledge?: boolean | null;
    /** What the applicant has left to back with: only on their own request (myPendingRequest), never on a keeper's list. */
    availableToBack_c?: number;
    /** Approved by the lead and waiting out the other keepers' 3-day objection window. */
    pendingChange?: KeeperChangeItem | null;
}

/** A keeper addition or removal the lead has made, open to objection for 3 days. */
export interface KeeperChangeItem {
    id: string;
    enterprisePubkey: string;
    kind: 'add' | 'remove';
    memberPubkey: string;
    memberCallsign: string;
    requestId: string | null;
    /** The pledge, whole hundredths of a Bean (the node keeps this key, as on KeeperRequestItem). */
    pledgedBacking: number;
    /** True when pledgedBacking is the pledge's named part only, as a keeper other than the lead reads it. */
    namedBackingOnly?: boolean;
    proposedBy: string;
    proposedByCallsign: string | null;
    status: 'pending' | 'applied' | 'objected' | 'failed';
    createdAt: string;
    appliesAt: string;
    resolvedAt: string | null;
    resolvedBy: string | null;
    resolvedByCallsign: string | null;
    reason: string | null;
}

export interface SuccessionProposalItem {
    id: string;
    enterprisePubkey: string;
    leadPubkey: string;
    candidatePubkey: string;
    proposedBy?: string;
    proposerPubkey?: string;
    proposedAt?: string;
    createdAt?: string;
    status: 'active' | 'passed' | 'cancelled';
    closedReason?: 'rejected' | 'expired' | 'lead_returned' | 'lead_changed' | 'candidate_gone' | null;
    deadlineAt?: string;
    resolvedAt?: string | null;
    executedAt?: string | null;
    /** Yes votes. */
    votesCount: number;
    noVotesCount?: number;
    votesRequired?: number;
    requiredVotes?: number;
    totalEligible?: number;
    votes?: Array<{ voterPubkey: string; callsign?: string; votedAt?: string; choice?: 'yes' | 'no' }>;
    candidateCallsign?: string;
    candidateAvatarUrl?: string | null;
    leadCallsign?: string;
    hasVoted?: boolean;
}

export async function requestToJoinEnterprise(treasury: string, pledgedBacking_c: number): Promise<{ success: boolean; request: KeeperRequestItem }> {
    return request('POST', `/api/enterprise/${encodeURIComponent(treasury)}/keepers/request`, { pledgedBacking_c });
}

export async function getEnterpriseKeeperRequests(treasury: string, status = 'pending'): Promise<{ success: boolean; requests: KeeperRequestItem[] }> {
    return request('GET', `/api/enterprise/${encodeURIComponent(treasury)}/keepers/requests?status=${encodeURIComponent(status)}`);
}

export async function approveKeeperRequest(treasury: string, requestId: string): Promise<{ success: boolean; backing_c: number; applied: boolean; change: KeeperChangeItem | null }> {
    return request('POST', `/api/enterprise/${encodeURIComponent(treasury)}/keepers/requests/${encodeURIComponent(requestId)}/approve`);
}

export async function declineKeeperRequest(treasury: string, requestId: string): Promise<{ success: boolean }> {
    return request('POST', `/api/enterprise/${encodeURIComponent(treasury)}/keepers/requests/${encodeURIComponent(requestId)}/decline`);
}

export async function getEnterpriseSuccession(treasury: string): Promise<{ success: boolean; leadInactivity: any; proposals: SuccessionProposalItem[]; activeProposal: SuccessionProposalItem | null }> {
    return request('GET', `/api/enterprise/${encodeURIComponent(treasury)}/succession`);
}

export async function proposeEnterpriseSuccession(treasury: string, candidatePubkey: string): Promise<{
    success: boolean;
    executed: boolean;
    leadMoved?: boolean;
    votesCount?: number;
    votesRequired?: number;
    status?: string;
    proposal: SuccessionProposalItem;
}> {
    return request('POST', `/api/enterprise/${encodeURIComponent(treasury)}/succession/propose`, { candidatePubkey });
}

/**
 * An enterprise's keepers' votes (DESIGN-group-decisions S2; routes/enterprise-decisions.ts). Only its keepers, and those on
 * a vote's roll, are answered; anyone else gets a 404, so null means "nothing for you", never an error to show.
 */
export async function getEnterpriseDecisions(treasury: string): Promise<ScopedDecisionList | null> {
    try {
        const body = await request<ScopedDecisionList>('GET', `/api/enterprise/${encodeURIComponent(treasury)}/decisions`);
        return body && Array.isArray(body.decisions) ? body : null;
    } catch {
        return null;
    }
}

/** A keeper proposes a vote. A pay-out names its recipient as params.to; the node checks everything again. */
export async function proposeEnterpriseDecision(treasury: string, body: {
    title: string; description: string; effect: ScopedEffect; subject?: string; params?: { to: string; amount_c: number; memo?: string };
}): Promise<{ success: boolean }> {
    return request('POST', `/api/enterprise/${encodeURIComponent(treasury)}/decisions`, body);
}

/** Yes or No on a keepers' vote. A vote can't be changed once cast. */
export async function voteEnterpriseDecision(treasury: string, decisionId: string, support: boolean): Promise<{ success: boolean }> {
    return request('POST', `/api/enterprise/${encodeURIComponent(treasury)}/decisions/${encodeURIComponent(decisionId)}/vote`, { support });
}

/**
 * A chat group's votes (DESIGN-group-decisions S3; routes/group-decisions.ts). Its members (any role) are answered, and those
 * on a vote's roll after they left; anyone else gets a 404, so null means "nothing for you", never an error to show.
 */
export async function getGroupDecisions(groupId: string): Promise<ScopedDecisionList | null> {
    try {
        const body = await request<ScopedDecisionList>('GET', `/api/groups/${encodeURIComponent(groupId)}/decisions`);
        return body && Array.isArray(body.decisions) ? body : null;
    } catch {
        return null;
    }
}

/** A member or convenor proposes a group vote: the group's own things only, never a recipient or an amount. */
export async function proposeGroupDecision(groupId: string, body: {
    title: string; description: string; effect: GroupEffect; subject?: string; params?: { role?: 'convenor' | 'member'; policy?: string };
}): Promise<{ success: boolean }> {
    return request('POST', `/api/groups/${encodeURIComponent(groupId)}/decisions`, body);
}

/** Yes or No on a group's vote. A vote can't be changed once cast. */
export async function voteGroupDecision(groupId: string, decisionId: string, support: boolean): Promise<{ success: boolean }> {
    return request('POST', `/api/groups/${encodeURIComponent(groupId)}/decisions/${encodeURIComponent(decisionId)}/vote`, { support });
}

export async function removeEnterpriseKeeper(treasury: string, memberPubkey: string): Promise<{ success: boolean; applied: boolean; change: KeeperChangeItem | null }> {
    return request('POST', `/api/enterprise/${encodeURIComponent(treasury)}/keepers/${encodeURIComponent(memberPubkey)}/remove`);
}

export async function objectToKeeperChange(treasury: string, changeId: string): Promise<{ success: boolean; change: KeeperChangeItem }> {
    return request('POST', `/api/enterprise/${encodeURIComponent(treasury)}/keepers/changes/${encodeURIComponent(changeId)}/object`);
}

export async function stepDownAsKeeper(treasury: string): Promise<{ success: boolean; promoted: string | null; paused: boolean; releasedBacking: number }> {
    return request('POST', `/api/enterprise/${encodeURIComponent(treasury)}/keepers/step-down`);
}

export async function voteEnterpriseSuccession(treasury: string, proposalId: string, choice: 'yes' | 'no' = 'yes'): Promise<{
    success: boolean;
    executed: boolean;
    leadMoved?: boolean;
    votesCount?: number;
    votesRequired?: number;
    status?: string;
    proposal?: SuccessionProposalItem;
}> {
    return request('POST', `/api/enterprise/${encodeURIComponent(treasury)}/succession/${encodeURIComponent(proposalId)}/vote`, { choice });
}

export interface EnterpriseThreadMessage {
    id: string;
    conversationId: string;
    authorPubkey: string;
    authorCallsign?: string;
    authorAvatar?: string | null;
    ciphertext: string;
    nonce: string;
    type: 'text' | 'removed' | string;
    metadata?: string;
    timestamp: string;
    editedAt?: string | null;
    systemType?: string;
}

export async function getEnterpriseThread(treasury: string, limit = 50, offset = 0): Promise<{ conversation: any; messages: EnterpriseThreadMessage[]; readOnly: boolean }> {
    return notedIfLocked(treasury, await request<{ conversation: any; messages: EnterpriseThreadMessage[]; readOnly: boolean }>('GET', `/api/treasury/${encodeURIComponent(treasury)}/thread?limit=${limit}&offset=${offset}`));
}

/** Readable by design, so never to a chat this browser has seen locked (lib/group-hold.ts readableLineTo). */
export async function postEnterpriseThreadMessage(treasury: string, text: string, clientId?: string): Promise<{ success: boolean; message: EnterpriseThreadMessage }> {
    const { leaving } = await readableLineTo(treasury, GROUP_HOLD_EVENT_TEXT);
    return request('POST', `/api/treasury/${encodeURIComponent(treasury)}/thread/message`, { text, clientId }, undefined, leaving);
}

export async function removeEnterpriseThreadMessage(treasury: string, messageId: string): Promise<{ success: boolean; message: EnterpriseThreadMessage }> {
    return request('POST', `/api/treasury/${encodeURIComponent(treasury)}/thread/remove`, { messageId });
}

// ===================== EVENT CHAT (docs/events-on-the-map.md §2.2) =====================

export interface EventThreadMessage {
    id: string;
    conversationId: string;
    authorPubkey: string;
    authorCallsign?: string;
    authorAvatar?: string | null;
    ciphertext: string;
    nonce: string;
    type: 'text' | 'removed' | string;
    metadata?: string;
    timestamp: string;
    editedAt?: string | null;
    /** A system line's kind, e.g. 'event_opened_to_going' (lib/events.ts eventChatSystemText). */
    systemType?: string;
}

export interface EventThreadView {
    conversation: Conversation;
    messages: EventThreadMessage[];
    readOnly: boolean;
    readOnlyReason: string | null;
    canPost: boolean;
    isHost: boolean;
    title: string;
    eventEndAt: string | null;
    eventState: string;
    /** The host's note for people going, pinned at the top of the chat rather than stored as a message. */
    privateNote: string | null;
    notice: string;
}

/** The chat of one event. The host and everyone marked Going may read it; everyone else gets a 403. */
export async function getEventChat(postId: string, limit = 50, offset = 0): Promise<EventThreadView> {
    return notedIfLocked(postId, await request<EventThreadView>('GET', `/api/marketplace/posts/${encodeURIComponent(postId)}/chat?limit=${limit}&offset=${offset}`));
}

/** Readable by design, so never to a chat this browser has seen locked (lib/group-hold.ts readableLineTo). */
export async function postEventChatMessage(postId: string, text: string, clientId?: string): Promise<{ success: boolean; message: EventThreadMessage }> {
    const { leaving } = await readableLineTo(postId, GROUP_HOLD_EVENT_TEXT);
    return request('POST', `/api/marketplace/posts/${encodeURIComponent(postId)}/chat/message`, { text, clientId }, undefined, leaving);
}

export async function removeEventChatMessage(postId: string, messageId: string): Promise<{ success: boolean; message: EventThreadMessage }> {
    return request('POST', `/api/marketplace/posts/${encodeURIComponent(postId)}/chat/remove`, { messageId });
}


// ===================== NODE CONFIG =====================

export interface NodeConfig {
    serviceRadius?: { lat: number; lng: number; radiusKm: number };
    publishToDirectory?: boolean;
}

export async function getNodeConfig(): Promise<NodeConfig> {
    return request('GET', '/api/node/config');
}

// ===================== RECOVERY ALERT (OWNER SIDE) =====================

export interface RecoverySessionInfo {
    collectionId: string;
    generation: number;
    startedAt?: string;
    expiresAt?: string;
    status?: string;
    progress?: any;
}

/**
 * Owner side: the recovery sessions live against the member's account. `count` is how many; `collections` the newest
 * few, never all of them (strangers can open any number, PR #1456 deciding review). A node from before the count lists
 * every one, and the count is that list's length. Nothing, on no answer.
 */
export async function getMyActiveRecoveryCollections(): Promise<{ count: number; collections: RecoverySessionInfo[] }> {
    try {
        const res = await request<{ count?: number; collections: RecoverySessionInfo[] }>('POST', '/api/recovery/collect/mine', {});
        const collections = res?.collections || [];
        return { count: typeof res?.count === 'number' ? res.count : collections.length, collections };
    } catch {
        return { count: 0, collections: [] };
    }
}

/**
 * Owner side: Cancels an active recovery session. On a node with one Stop (stopEveryRecoveryCollection), naming one
 * stops them all.
 */
export async function cancelRecoveryCollection(collectionId: string): Promise<boolean> {
    const res = await request<{ cancelled: boolean }>('POST', '/api/recovery/collect/cancel', {
        collectionId,
    });
    return !!res?.cancelled;
}

/**
 * Owner side: Stop It Now. Stops every live recovery session against the account and returns how many are still live,
 * by the node's own count, so "all cancelled" is said only when it is true.
 *
 * One request: the node stops them all however many there are, and answers with `live`. Throws when the node gave no
 * number: "all cancelled" is never said on a guess.
 */
export async function stopEveryRecoveryCollection(): Promise<number> {
    const res = await request<{ live?: number }>('POST', '/api/recovery/collect/cancel', {});
    if (typeof res?.live === 'number') return res.live;
    throw new Error('The node did not say how many recovery sessions are still live');
}

/** The 403s that say the key has no account at this community (the phone's NO_ACCOUNT_THERE, utils/vault-move.ts). */
const NO_ACCOUNT_THERE: ReadonlySet<unknown> = new Set(['account_closed', 'key_invalidated', 'not_a_member']);
/** Whether a failed request is the community's own answer that this key has no account there: nothing there brings it back. */
export function noAccountThere(error: unknown): boolean {
    const said = error as { status?: unknown; code?: unknown } | null;
    return said?.status === 403 && NO_ACCOUNT_THERE.has(said.code);
}

/**
 * The sign-ins that bring this account back, as the node holds them (`enrolledSso` of `POST /api/recovery/shares/status`,
 * signed): the one a browser joined the global community with (G11-c), and any a phone connected. An empty list is
 * "none", as is the node saying the key has no account there; null is "could not ask" (no answer, any other refusal, a body
 * without the list), which says nothing either way. Read by lib/way-back-answer.ts alone.
 */
export async function getSignInRecovery(): Promise<string[] | null> {
    try {
        const res = await request<{ enrolledSso?: unknown }>('POST', '/api/recovery/shares/status', {});
        return Array.isArray(res?.enrolledSso) ? res.enrolledSso.filter((p): p is string => typeof p === 'string') : null;
    } catch (e) {
        return noAccountThere(e) ? [] : null;
    }
}

/**
 * The sign-ins whose copy this community's server can't find from the sign-in alone yet (recovery S4): Account Protection
 * offers each a Refresh. From the same signed `POST /api/recovery/shares/status`, by core's rule for both apps
 * (signInsToRefresh): empty for a server from before S4, no answer, or anything else, so nothing is offered on a guess.
 * Asked only once the node has named a sign-in (getSignInRecovery). Never throws.
 */
export async function getSignInsToRefresh(): Promise<string[]> {
    try {
        return signInsToRefresh(await request<unknown>('POST', '/api/recovery/shares/status', {}));
    } catch {
        return [];
    }
}

/**
 * Remove this community's copy of the account for one sign-in ("Where your account can be brought back from", vault
 * rethink VR1): the signed `DELETE /api/recovery/shares/sso/:provider`, as the phone sends it. True only on the server's
 * own answer (routes/keepers.ts): a 2xx whose JSON names the copy removed, or a 404 with its JSON `error` (it keeps none
 * for that sign-in). False for anything else: no answer, a refusal, or an answer that isn't the server's (a proxy's
 * page, a 2xx naming nothing), as the phone's removeCommunityCopy (utils/vault-move.ts) counts them. Never throws.
 */
export async function removeSignInCopy(provider: string): Promise<boolean> {
    try {
        const res = await signedFetch('DELETE', `/api/recovery/shares/sso/${encodeURIComponent(provider)}`);
        if (!res.ok && res.status !== 404) return false;
        const body = await res.json().catch(() => null) as { removed?: unknown; error?: unknown } | null;
        if (!body || typeof body !== 'object') return false;
        return res.ok ? body.removed === provider : typeof body.error === 'string';
    } catch {
        return false;
    }
}


// ===================== NOTIFICATION PREFERENCES =====================

export async function getNotificationPreferences(pubkey: string): Promise<any> {
    return request<any>('GET', `/api/members/preferences?publicKey=${encodeURIComponent(pubkey)}`);
}

export async function updateNotificationPreferences(pubkey: string, preferences: Record<string, boolean | number[] | string>): Promise<any> {
    return request<any>('POST', '/api/members/preferences', { publicKey: pubkey, preferences });
}

// ===================== HOME =====================

/** A Home read: the answer and its tag, or the node saying the copy whose tag was sent is still the answer. */
export type HomeRead = { notModified: false; answer: HomeAnswer; etag: string | null } | { notModified: true; etag: string };

/**
 * The whole Home screen in one read (GET /api/home, routes/home.ts): signed for a member, unsigned in the global lobby.
 * `cards` is what the member's layout shows; absent, the node uses the account's own layout.
 *
 * The node tags each answer (`private, max-age=0, must-revalidate`). With `etag`, the tag of the copy the app keeps
 * (lib/home-cache.ts), an unchanged Home is a 304 and costs headers only (design §5.2). The app sends the tag itself
 * rather than leaning on the browser's cache, which keeps nothing in a private window, in some in-app browsers, or over a
 * certificate the browser was told to accept; and only to the node that served this page: another origin's preflight
 * refuses the header and doesn't let the page read the tag, so there the browser revalidates on its own, if it can.
 * `signal` lets a reader that stops waiting (a tool's `place`) let the request go.
 */
export async function getHome(params: { cards?: readonly string[]; lat?: number; lng?: number } = {}, etag?: string | null, signal?: AbortSignal): Promise<HomeRead> {
    const q = new URLSearchParams();
    if (params.cards) q.set('cards', params.cards.join(','));
    // This app opens an enterprise's own screen and a chat group's (HomePage needsLine, { to: 'enterprise' | 'group', id }), so
    // the node may point a keepers' or a group's vote line there and count it, and a group invitation's ({ to: 'invite' },
    // the group's info with Join), so it sends the line for the member's open invitations (routes/home-answer.ts
    // parseLands). The two ship together. And People → Invites, where requests to join are listed and answered (front doors
    // S2, components/WantsToJoin): `people` gets "N people asked to join" as its own line landing there ({ to: 'people' }),
    // for owners and admins out of the admin line (whose settings page has no list of them), and for any member where any
    // member may answer, once a request has waited 3 days.
    // `asks`: and a member's ask that an admin invite someone (components/InviteAsks).
    // `first-need`: and First steps' line "Ask for one thing you'd pay a neighbour for", which opens the composer on a Need (cold-start
    // N2): the node keeps First steps up for that line alone only for an app that says it draws it (home-answer.ts HomeLanding).
    // `words`: and First steps' line "Keep your 12 words safe" (DESIGN-home-default-fable.md §2.4, slice D3): the node keeps the
    // card up for that line only for an app that says it draws it.
    // `learn`: and Learn's To check (slice K4): "Local knowledge to check: 3" in Needs you, and the Learn card's "3 to check ›".
    // `bills`: and a line for each bill waiting on the member ({ to: 'bill', id }), which opens its sheet in Your deals → Bills
    // (components/Bills.tsx; DESIGN-getting-paid-fable §4.4).
    q.set('lands', 'enterprise,group,invite,people,asks,first-need,words,learn,bills');
    if (typeof params.lat === 'number' && typeof params.lng === 'number' && Number.isFinite(params.lat) && Number.isFinite(params.lng)) {
        q.set('lat', String(params.lat));
        q.set('lng', String(params.lng));
    }
    const qs = q.toString();
    const path = `/api/home${qs ? `?${qs}` : ''}`;
    const base = getNodeApiUrl();
    const sameOrigin = !base || (typeof window !== 'undefined' && base === window.location.origin);
    // The member's language, as request() sends it (lib/language.ts), so a refusal comes back in it.
    const headers: Record<string, string> = { ...languageHeaders(base) };
    // Signed as request() signs: by the member when there is one, nothing for a visitor.
    const identity = await loadIdentity();
    if (identity && identity.privateKey) {
        try {
            Object.assign(headers, await signedHeaders('GET', path, '', identity.privateKey, identity.publicKey));
        } catch (e) {
            console.warn('[API] Could not sign request:', e);
        }
    }
    const conditional = !!etag && sameOrigin;
    if (conditional) headers['If-None-Match'] = etag!;
    if (base) await refuseIfNodeTooOld(base, signal);
    const res = await fetch(`${base}${path}`, { method: 'GET', headers, cache: sameOrigin ? 'no-store' : 'no-cache', ...(signal ? { signal } : {}) });
    if (res.status === 304 && conditional) return { notModified: true, etag: etag! };
    if (!res.ok) throw await refusalError(res, 'GET');
    return { notModified: false, answer: await res.json() as HomeAnswer, etag: sameOrigin ? res.headers.get('ETag') : null };
}

/**
 * What the node kept of the Home keys a save named (H1): the layout that won, the interests it knew, and when those last
 * changed there (lib/home-interests.ts compares it with the stamp an unsaved change was made on).
 */
export interface SavedHomePreferences { success: boolean; 'home.layout'?: unknown; interests?: string[]; interestsUpdatedAt?: string }

/**
 * Save the member's Home layout and/or interests on their account (H1's two preference keys). A node from before the
 * card frame refuses a version-2 layout with a 400 (the error carries `status`): pages/HomePage.tsx keeps the cards in
 * this browser then, and sends them again at the next landing.
 */
/**
 * `words_kept`: "I still have my 12 words", or Yes after the recovery kit (DESIGN-home-default-fable.md §2.5): kept on
 * the account, one way (a false never clears it), and First steps' words line and the 12-words card on Home end with it.
 */
export async function saveHomePreferences(publicKey: string, preferences: { 'home.layout'?: HomeLayoutV2; interests?: string[]; tour?: TourRecord; saw_ledger?: boolean; words_kept?: true }): Promise<SavedHomePreferences> {
    return request<SavedHomePreferences>('POST', '/api/members/preferences', { publicKey, preferences });
}

// ===================== DIAGNOSTICS & NODE STATS =====================

/**
 * The node's counts for Settings → Diagnostics, or null where the node did not answer. Each count is null where the node
 * left it out (Share Member Count off, and this reader not answered as a member: lib/shared-figure.ts), never 0.
 */
export async function getNodeStats(): Promise<{ members: number | null; posts: number | null; transactions: number | null } | null> {
    try {
        const health = await request<{
            tree?: { totalMembers?: unknown };
            activity?: { totalPosts?: unknown; totalTransactions?: unknown };
        }>('GET', '/api/community/health');
        return {
            members: sharedFigure(health?.tree?.totalMembers),
            posts: sharedFigure(health?.activity?.totalPosts),
            transactions: sharedFigure(health?.activity?.totalTransactions),
        };
    } catch {
        return null;
    }
}

// ===================== QR DEVICE PAIRING (#89) =====================

export async function initPairingApi(sessionId: string, desktopPubHex: string): Promise<{ success: boolean; expiresAt: number }> {
    return request<{ success: boolean; expiresAt: number }>('POST', '/api/pair/init', { sessionId, desktopPubHex });
}

/** The other way (front doors S9): this browser brings its account to a phone. The same session and binding cookie. */
export async function initPairingToPhoneApi(sessionId: string, desktopPubHex: string): Promise<{ success: boolean; expiresAt: number }> {
    return request<{ success: boolean; expiresAt: number }>('POST', '/api/pair/init', { sessionId, desktopPubHex, to: 'phone' });
}

/**
 * This browser's view of a to-phone session: a phone scanned ('confirming'), its digits typed ('released', with its key),
 * sent, collected (the phone has the seal, not yet the account), then the phone's own word: 'saved' or 'not-saved'.
 */
export async function pollPairingToPhoneApi(sessionId: string): Promise<{
    status: 'waiting' | 'confirming' | 'released' | 'sent' | 'collected' | 'saved' | 'not-saved' | 'burned' | 'expired' | 'wrong-browser';
    phonePubHex?: string;
}> {
    const base = getNodeApiUrl();
    if (base) await refuseIfNodeTooOld(base);
    const res = await fetch(`${base}/api/pair/poll?session=${encodeURIComponent(sessionId)}`, { cache: 'no-store' });
    return res.json().catch(() => ({ status: 'expired' as const }));
}

/** The account, sealed to the phone's key, sent once its digits matched (the binding cookie goes with it). */
export async function sendToPhoneApi(sessionId: string, nonceHex: string, ciphertextHex: string): Promise<{ ok: boolean; status: number }> {
    const base = getNodeApiUrl();
    if (base) await refuseIfNodeTooOld(base);
    const res = await writeSaid(fetch(`${base}/api/pair/send`, {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId, nonceHex, ciphertextHex }),
    }));
    return { ok: res.ok, status: res.status };
}

/**
 * The four digits the phone shows (number matching). The relay holds the phone's account until this browser, the one
 * holding the session's binding cookie, types them: 'released', 'wrong' (tries left), or 'burned' after three wrong.
 */
export async function confirmPairingApi(sessionId: string, code: string): Promise<{ result: 'released' | 'wrong' | 'burned' | 'wrong-browser' | 'expired' | 'not-confirming'; triesLeft?: number }> {
    const base = getNodeApiUrl();
    if (base) await refuseIfNodeTooOld(base);
    const res = await writeSaid(fetch(`${base}/api/pair/confirm`, {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId, code }),
    }));
    return res.json().catch(() => ({ result: 'expired' as const }));
}

export async function pollPairingApi(sessionId: string): Promise<{
    status: 'waiting' | 'confirming' | 'transferred' | 'burned' | 'expired' | 'wrong-browser';
    desktopPubHex?: string;
    payload?: {
        mobilePubHex: string;
        nonceHex: string;
        ciphertextHex: string;
    };
}> {
    return request<any>('GET', `/api/pair/poll?session=${encodeURIComponent(sessionId)}`);
}

export async function cancelPairingApi(sessionId: string): Promise<void> {
    try {
        await request<void>('POST', '/api/pair/cancel', { sessionId });
    } catch {
        // Best effort cancellation
    }
}

// ===================== PRICING GUIDE (#206) =====================

export async function getPricingGuideApi(category?: string, query?: string): Promise<{
    items: import('@beanpool/core').PricingGuideItem[];
    config: import('@beanpool/core').PricingConfig;
    categories: import('@beanpool/core').PricingCategoryMeta[];
}> {
    const params = new URLSearchParams();
    if (category && category !== 'all') params.set('category', category);
    if (query) params.set('q', query);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return request<any>('GET', `/api/pricing-guide${qs}`);
}

export async function submitPricingReportApi(
    itemId: string,
    reportType: 'too_high' | 'too_low' | 'other',
    comment?: string,
    reporterPubkey?: string
): Promise<{ success: boolean; reportId?: string }> {
    return request<any>('POST', '/api/pricing-guide/report', {
        itemId,
        reportType,
        comment,
        reporterPubkey,
    });
}

// ===================== LIVING ACTIVITY WATERFALL (#208) =====================

export interface ActivityFeedItem {
    id: number;
    // Mirrors ActivityEventType on the node (apps/server/src/db/activity-feed-db.ts). 'dispute_resolved'
    // has always been served here; leaving it out of the union only hid it from the client's own mapping.
    eventType: 'member_joined' | 'trade_completed' | 'rating_given' | 'post_created' | 'dispute_resolved';
    actorPubkey: string;
    actorCallsign?: string;
    targetPubkey?: string;
    targetCallsign?: string;
    metadata?: Record<string, any>;
    createdAt: string;
}

export async function getActivityFeedApi(limit: number = 50, offset: number = 0): Promise<{
    feed: ActivityFeedItem[];
}> {
    return request<any>('GET', `/api/activity/feed?limit=${limit}&offset=${offset}`);
}

// ===================== ACCOUNT DELETION & PURGE (#99) =====================

/**
 * Settings' Delete my account: the node the web app talks to deletes `identity`'s account. Signed with that identity's key,
 * as the phone does, never with the one this browser holds by the time it goes: another tab can have signed another account
 * in. What its answer means is core's readDeleteAnswer; a request that failed on the way throws. Callers go through
 * lib/delete-here.ts `purgeHere`, which gives up after a timeout (`signal`) and has the last word before it goes (`leaving`),
 * and only `deleted` lets it touch this browser.
 */
export async function purgeAccountApi(identity: BeanPoolIdentity, signal?: AbortSignal, leaving?: () => Promise<void>): Promise<DeleteAnswer> {
    const res = await signedFetchWithKey('POST', '/api/member/purge', { action: 'purge_account' }, identity.privateKey, identity.publicKey, signal, leaving);
    return readDeleteAnswer(res.status, await res.json().catch(() => undefined));
}



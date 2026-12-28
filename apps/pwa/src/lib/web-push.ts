/**
 * "Tell me when they answer" on the waiting page (scratch/fable-design/DESIGN-web-notifications-fable.md §2.2-§2.4, slice
 * W1): web push from the community's own server, with its own key, to a browser that asked to join.
 *
 * Asked only at the tap, with the reason first (memory permissions-only-when-asked): nothing here runs on load. The tap
 * registers the one service worker (public/sw.js, scope /app/), asks the browser, subscribes with the community's key
 * (GET /api/web-push/key) and posts the subscription, signed by the key that asked (lib/api.ts signedFetchAt, the one file
 * that signs). The answer's `pushKey` is pinned with the request, so a click can tell a notice the community signed for
 * this key from a forgery ({@link noticeInLocation}).
 *
 * Where push can't work, the tap says so in plain words, found by feature tests, never by the browser's name where a test
 * exists ({@link pushPlace}): an iPhone outside the Home Screen, a browser with no push, a private window, a page reached
 * over http, notifications blocked. The waiting page's own 5-minute check and the 30-day invite carry the yes either way.
 */
import {
    markNotifyAsk, notifyAskRecordFrom, notifyAsks, notifyBrowserOutcome, notifyBrowserPhone, notifyBrowserPrompter, notifyJoinStep, notifyOutcomeEvent, t,
    verifyPushNotice, word, type NotifyAskEvent, type NotifyAskRecord, type NotifyAskSurface, type NotifyBrowser, type NotifyBrowserResult,
    type NotifyJoinPath, type NotifyLineKind, type NotifyPhone, type NotifyPrompter,
} from '@beanpool/core';
import { getNodeApiUrl, sendSignedAt, signedFetchAt } from './api';
import { isNodeTooOldError, refuseIfNodeTooOld } from './node-version-gate';
import type { BeanPoolIdentity } from './identity';
import { APP_STORE_URL, PLAY_URL } from './peek';

export const WEB_PUSH_PATH = '/api/web-push';
export const WEB_PUSH_KEY_PATH = '/api/web-push/key';
export const SERVICE_WORKER_URL = '/sw.js';
export const SERVICE_WORKER_SCOPE = '/app/';
const STORE_KEY = 'beanpool_web_push';

export const TELL_ME_WORDS = {
    title: word('Tell me when they answer'),
    line: word("We'll tell you on this device when {name} answers, even with this page closed. Nothing else."),
    button: word('Tell me'),
    asking: word('Asking your browser…'),
    granted: word("✓ We'll tell you here when {name} answers."),
    whileRunning: word("We'll tell you here while {browser} is running."),
    safari: word("We'll tell you here, even with Safari closed."),
    phone: word("We'll tell you on this phone, even with the browser closed."),
    homeScreen: word('On an iPhone, notifications only work from the Home Screen. Tap Share, then Add to Home Screen, open BeanPool from there and tap Tell me again.'),
    cannot: word("Notifications can't reach this browser. Come back to this page: it checks every few minutes while open, and a yes keeps for 30 days."),
    blocked: word('Your browser blocked them for this site: allow them from the icon by the address.'),
    failed: word("This community couldn't take the request to tell you. Come back to this page: it checks every few minutes while open."),
    /** What a click on a notice the browser can't trust shows, once: the phone's own sentence (apps/native utils/push-notice-check.ts). */
    forged: word("That notification didn't come from your community. Ignore what it said. BeanPool never asks for your 12 words or a password in a notification."),
} as const;

export const FORGED_NOTICE_LINE = TELL_ME_WORDS.forged;

/** Plain sentences for each failure after notifications are allowed: browser-side vs community-side vs each node refusal code. */
export const WEB_PUSH_FAILURE_WORDS = {
    browser: word("This browser couldn't set up notifications. Some browsers, such as Brave, keep push switched off in their own settings, or you can try another browser."),
    key: word("This community couldn't provide its notification key. Try again in a moment."),
    nodeTooOld: word("This community's server needs an update before it can send browser notifications."),
    nodeUnreachable: word("This community couldn't be reached right now. Try again in a moment."),
    network: word("Couldn't reach this community to save your notification request. Try again in a moment."),
    rateLimited: word('Too many new browsers for this account today. Try again tomorrow.'),
    standby: word("This server is a standby copy of the community, so it can't turn on browser notifications. Try again at the community's main address."),
    noSealKey: word("This community can't save browser notifications right now. Try again in a moment."),
    noKey: word("This community can't send browser notifications right now. Try again in a moment."),
    noOpenRequest: word('Only members, or people with an open request to join, can turn on notifications here.'),
    featureOff: word("This community isn't taking notification requests right now."),
    badSubscription: word("This community couldn't accept this browser's notification subscription."),
    badHost: word("This community's address couldn't be used for notifications."),
    badRequest: word("This community couldn't accept this notification request."),
    unsigned: word("This community couldn't verify your account for this request. Reload the page and try again."),
    fallback: word("This community couldn't take the request. Try again in a moment."),
} as const;

/** Where this browser stands for push, by feature tests in the design's order (§2.4). */
export type PushPlace =
    /** Push works: a computer's Chrome, Edge, Firefox or Brave, which deliver while the browser runs. */
    | { kind: 'ok'; device: 'computer'; browser: string }
    /** Safari on a Mac: Apple's service delivers with Safari closed. */
    | { kind: 'ok'; device: 'safari' }
    /** A phone's browser, or BeanPool opened from an iPhone's Home Screen. */
    | { kind: 'ok'; device: 'phone' }
    /** An iPhone or iPad in Safari, iOS 16.4 or later: only a Home Screen app gets push. */
    | { kind: 'home-screen' }
    /** No push here: an older iPhone, a private window, http, no PushManager. */
    | { kind: 'none'; phone: boolean }
    /** The browser blocked notifications for this site. */
    | { kind: 'blocked'; phone: boolean };

export interface PushEnv {
    userAgent: string;
    maxTouchPoints: number;
    secure: boolean;
    serviceWorker: boolean;
    pushManager: boolean;
    notification: boolean;
    permission: string | null;
    standalone: boolean;
    brave: boolean;
}

/** This browser's own answers to the feature tests. */
export function pushEnv(): PushEnv {
    const nav = navigator as Navigator & { standalone?: boolean; brave?: unknown };
    let standalone = nav.standalone === true;
    try { standalone ||= window.matchMedia('(display-mode: standalone)').matches; } catch { /* no matchMedia: not standalone */ }
    const notification = typeof window !== 'undefined' && 'Notification' in window;
    return {
        userAgent: nav.userAgent ?? '',
        maxTouchPoints: nav.maxTouchPoints ?? 0,
        secure: typeof window !== 'undefined' && window.isSecureContext === true,
        serviceWorker: 'serviceWorker' in nav,
        pushManager: typeof window !== 'undefined' && 'PushManager' in window,
        notification,
        permission: notification ? Notification.permission : null,
        standalone,
        brave: !!nav.brave,
    };
}

function iosVersion(ua: string): number | null {
    const m = /\bOS (\d+)[_.](\d+)/.exec(ua);
    return m ? Number(m[1]) + Number(m[2]) / 100 : null;
}

/** An iPhone or iPad. An iPad asking for desktop sites calls itself a Macintosh, but has a touch screen. */
export function isIos(env: Pick<PushEnv, 'userAgent' | 'maxTouchPoints'>): boolean {
    return /\b(iPhone|iPad|iPod)\b/.test(env.userAgent) || (/\bMacintosh\b/.test(env.userAgent) && env.maxTouchPoints > 1);
}

/** Which browser this is, by its user agent (Brave by its own flag). Null: none of these. */
export function browserName(env: Pick<PushEnv, 'userAgent' | 'brave'>): 'Edge' | 'Firefox' | 'Brave' | 'Chrome' | 'Safari' | null {
    // Chrome-like browsers say Chrome in their user agent too, so Edge comes first.
    if (/\bEdg\//.test(env.userAgent)) return 'Edge';
    if (/\bFirefox\//.test(env.userAgent)) return 'Firefox';
    if (env.brave) return 'Brave';
    if (/Chrom(e|ium)\//.test(env.userAgent)) return 'Chrome';
    // Every Chromium browser says Safari/ too: Safari itself says Version/ and no Chromium, Edge or Firefox.
    if (/\bVersion\/[\d.]+.*\bSafari\//.test(env.userAgent) && !/Chrom|CriOS|FxiOS|Edg/.test(env.userAgent)) return 'Safari';
    return null;
}

/** The feature tests (design §2.4): push primitives and a secure page first, then an iPhone outside the Home Screen, then permission. */
export function pushPlace(env: PushEnv = pushEnv()): PushPlace {
    const ios = isIos(env);
    const phone = ios || /\bAndroid\b/.test(env.userAgent);
    const primitives = env.serviceWorker && env.pushManager && env.notification && env.secure;
    // Safari on an iPhone exposes no PushManager outside a Home Screen app, so this comes before the primitives' answer.
    if (ios && !env.standalone && (iosVersion(env.userAgent) ?? 0) >= 16.4) return { kind: 'home-screen' };
    if (!primitives) return { kind: 'none', phone };
    if (env.permission === 'denied') return { kind: 'blocked', phone };
    if (phone) return { kind: 'ok', device: 'phone' };
    // Only for the words: which browser has to keep running.
    const browser = browserName(env);
    if (browser === 'Safari') return { kind: 'ok', device: 'safari' };
    return { kind: 'ok', device: 'computer', browser: browser ?? t('your browser') };
}

/** The line under ✓ once this browser is subscribed: how long it can be told (design §2.4). */
export function grantedLine(place: PushPlace): string {
    if (place.kind !== 'ok') return '';
    if (place.device === 'phone') return t(TELL_ME_WORDS.phone);
    if (place.device === 'safari') return t(TELL_ME_WORDS.safari);
    return t(TELL_ME_WORDS.whileRunning, { browser: place.browser });
}

/** What the card says where push can't work, and whether the app's store link goes above it (a phone: Decision 3). */
export function cannotLines(place: PushPlace): { lines: string[]; getApp: string | null } {
    const appFor = (ua: string) => (/\bAndroid\b/.test(ua) ? PLAY_URL : APP_STORE_URL);
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    if (place.kind === 'home-screen') return { lines: [t(TELL_ME_WORDS.homeScreen)], getApp: APP_STORE_URL };
    if (place.kind === 'none') return { lines: [t(TELL_ME_WORDS.cannot)], getApp: place.phone ? appFor(ua) : null };
    if (place.kind === 'blocked') return { lines: [t(TELL_ME_WORDS.blocked), t(TELL_ME_WORDS.cannot)], getApp: place.phone ? appFor(ua) : null };
    return { lines: [], getApp: null };
}

// ── What this browser keeps: the subscription's id and the community's notice key, with the request ──────────────

/**
 * What this browser keeps for a key at a community. `for` is the tap that made it: `asker`, Tell me on the waiting page (the
 * yes, nothing else); `member`, a member's Turn on (every kind their phone is told). Only a member's pin is given again at
 * each open and reads On in Settings: a Tell me kept after the key joined never becomes the member's notifications without
 * a tap on Turn on.
 */
export interface WebPushPin { origin: string; publicKey: string; subId: string; pushKey: string | null; vapidKey: string; for: 'asker' | 'member' }

/** Whether this pin is a member's own Turn on (anything else, a Tell me's included, is not). */
export function isMemberPin(pin: WebPushPin | null): boolean {
    return pin?.for === 'member';
}

export function readWebPushPin(origin: string, publicKey: string): WebPushPin | null {
    try {
        const all = JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]') as WebPushPin[];
        return Array.isArray(all) ? all.find(p => p.origin === origin && p.publicKey === publicKey) ?? null : null;
    } catch {
        return null;
    }
}

function writeWebPushPin(pin: WebPushPin): void {
    try {
        const all = (JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]') as WebPushPin[]).filter(p => !(p.origin === pin.origin && p.publicKey === pin.publicKey));
        localStorage.setItem(STORE_KEY, JSON.stringify([...all, pin].slice(-10)));
    } catch { /* not kept: the card asks again next time */ }
}

export function forgetWebPushPin(origin: string, publicKey: string): void {
    try {
        const all = (JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]') as WebPushPin[]).filter(p => !(p.origin === origin && p.publicKey === publicKey));
        localStorage.setItem(STORE_KEY, JSON.stringify(all));
    } catch { /* nothing kept */ }
}

// ── The tap ──────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Why turning on or keeping web push failed after permission (or where permission itself threw):
 * - `browser`: the browser couldn't register/activate the worker or make a push subscription
 * - `key`: reading the community's web push key failed (non-2xx without a specific refusal code, bad JSON, missing/invalid key, or network error)
 * - `node_too_old`: the community's server is older than MIN_NODE_VERSION or its version couldn't be read
 * - `network`: posting the subscription to the community didn't reach it (network error or timeout)
 * - `refused`: the community answered POST /api/web-push (or GET /api/web-push/key with `standby`/`no_key`) with a refusal (`status` and its `code`, if any)
 */
export type WebPushFailure =
    | { reason: 'browser' }
    | { reason: 'key' }
    | { reason: 'node_too_old'; nodeVersion: string | null }
    | { reason: 'network' }
    | { reason: 'refused'; status: number; code: string | null };

export type TellMeResult =
    | { ok: true; place: PushPlace }
    | { ok: false; place: PushPlace; reason: 'cannot' | 'blocked' | 'dismissed' }
    | ({ ok: false; place: PushPlace } & WebPushFailure);

export function isWebPushFailure(r: TellMeResult): r is { ok: false; place: PushPlace } & WebPushFailure {
    return !r.ok && r.reason !== 'cannot' && r.reason !== 'blocked' && r.reason !== 'dismissed';
}

/** Plain translated sentence for a web push failure, naming which side refused without raw error text. */
export function webPushFailureMessage(failure: WebPushFailure, surface: 'member' | 'waiting' = 'member'): string {
    if (failure.reason === 'browser') return t(WEB_PUSH_FAILURE_WORDS.browser);
    if (failure.reason === 'key') return t(WEB_PUSH_FAILURE_WORDS.key);
    if (failure.reason === 'node_too_old') {
        return failure.nodeVersion ? t(WEB_PUSH_FAILURE_WORDS.nodeTooOld) : t(WEB_PUSH_FAILURE_WORDS.nodeUnreachable);
    }
    if (failure.reason === 'network') return t(WEB_PUSH_FAILURE_WORDS.network);
    switch (failure.code) {
        case 'key_rate_limited': return t(WEB_PUSH_FAILURE_WORDS.rateLimited);
        case 'standby': return t(WEB_PUSH_FAILURE_WORDS.standby);
        case 'no_seal_key': return t(WEB_PUSH_FAILURE_WORDS.noSealKey);
        case 'no_key': return t(WEB_PUSH_FAILURE_WORDS.noKey);
        case 'no_open_request': return t(WEB_PUSH_FAILURE_WORDS.noOpenRequest);
        case 'feature_off': return t(WEB_PUSH_FAILURE_WORDS.featureOff);
        case 'bad_subscription': return t(WEB_PUSH_FAILURE_WORDS.badSubscription);
        case 'bad_host': return t(WEB_PUSH_FAILURE_WORDS.badHost);
        case 'unsigned': return t(WEB_PUSH_FAILURE_WORDS.unsigned);
    }
    if (failure.code === null) {
        if (failure.status === 400) return t(WEB_PUSH_FAILURE_WORDS.badRequest);
        if (failure.status === 401) return t(WEB_PUSH_FAILURE_WORDS.unsigned);
        if (failure.status === 503) return t(WEB_PUSH_FAILURE_WORDS.nodeUnreachable);
    }
    return surface === 'waiting' ? t(TELL_ME_WORDS.failed) : t(WEB_PUSH_FAILURE_WORDS.fallback);
}

const TIMEOUT_MS = 20_000;

/**
 * The tap on Tell me. Everything that touches the browser's push happens here and only here: the worker's registration,
 * the permission prompt, the subscription. Never throws.
 */
export async function tellMeWhenTheyAnswer(origin: string, identity: BeanPoolIdentity, lang: string, env: PushEnv = pushEnv()): Promise<TellMeResult> {
    return subscribeAtTap(origin, identity, lang, env, 'asker');
}

/**
 * The tap on Turn on (a member: the join's last screen or Home's once card, slice N5a, or Settings → Notifications' row; web push W2): the same
 * steps as Tell me, and the node keeps this browser as the member's, told every kind their phone is. Never throws.
 */
export async function turnOnWebPush(origin: string, identity: BeanPoolIdentity, lang: string, env: PushEnv = pushEnv()): Promise<TellMeResult> {
    return subscribeAtTap(origin, identity, lang, env, 'member');
}

/**
 * Told from another origin (DESIGN-global-yes-join-fable.md §2.4, slice Y2): the scope of the worker registration this
 * browser keeps for one community a member asked from Home's Find card, `/app/knock/<host>/`. A registration holds one
 * subscription, bound to one community's key, so each asked community has its own, and the member's own at /app/ (Turn on,
 * this community's key) is never touched. Null for an address that is no https origin.
 */
export function knockScope(origin: string): string | null {
    try {
        const u = new URL(origin);
        return u.protocol === 'https:' && u.origin === origin && /^[a-z0-9.-]+(?::\d{1,5})?$/.test(u.host) ? `/app/knock/${u.host}/` : null;
    } catch {
        return null;
    }
}

/**
 * The tap on Tell me on Home's Find card, on the row of a community this member asked from here (slice Y2): the same steps
 * as the waiting page's, with this browser's registration for that community ({@link knockScope}), that community's key,
 * and the subscription given to that community, signed by the key that asked (the community keeps it only for a key with a
 * request open there: anyone else 403). The click on its notice lands on Home's row (public/sw.js, lib/knock-landing.ts).
 * Never throws.
 */
export async function tellMeAtHome(origin: string, identity: BeanPoolIdentity, lang: string, env: PushEnv = pushEnv()): Promise<TellMeResult> {
    const scope = knockScope(origin);
    if (!scope) return { ok: false, place: pushPlace(env), reason: 'refused', status: 400, code: 'bad_host' };
    const result = await subscribeAtTap(origin, identity, lang, env, 'asker', scope);
    // A tap that failed after the registration was made (the key read refused, the subscription not taken) leaves it with no
    // pin, so Home's let-go would never find it: it ends here, unless an earlier Tell me for this key is still kept there.
    if (!result.ok && !readWebPushPin(origin, identity.publicKey)) await endRegistration(scope).catch(() => {});
    return result;
}

/**
 * Home lets go of a community it asked to be told by (slice Y2): the request was answered and used (the key joined there),
 * cancelled, or has nothing open there any more. The community lets go of this browser (DELETE, signed, never awaited:
 * it lets the row go with the request anyway), the pin goes, and this browser's registration for that community ends, so
 * nothing more can arrive from it. Only that registration: its scope is checked exactly, so the member's own at /app/
 * stays. At most LET_GO_WAIT_MS. Never throws.
 */
export async function stopTellingMeAtHome(origin: string, identity: BeanPoolIdentity): Promise<void> {
    const pin = readWebPushPin(origin, identity.publicKey);
    const scope = knockScope(origin);
    if (pin) forgetWebPushPin(origin, identity.publicKey);
    const work = Promise.allSettled([
        pin ? sendSignedAt('DELETE', origin, WEB_PUSH_PATH, JSON.stringify({ subId: pin.subId }), identity) : Promise.resolve(),
        scope ? endRegistration(scope) : Promise.resolve(),
    ]);
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([work, new Promise(resolve => { timer = setTimeout(resolve, LET_GO_WAIT_MS); })]);
    clearTimeout(timer);
}

/** The registration at exactly `scope`, if this browser has one: its subscription ends and it goes. */
async function endRegistration(scope: string): Promise<void> {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const registration = await navigator.serviceWorker.getRegistration(scope);
    // getRegistration answers the registration whose scope covers the address best, which can be the member's own at /app/.
    if (!registration || new URL(registration.scope).pathname !== scope) return;
    await endThis(registration);
}

async function endThis(registration: ServiceWorkerRegistration): Promise<void> {
    await (await registration.pushManager?.getSubscription())?.unsubscribe().catch(() => false);
    await registration.unregister();
}

/** A registration's scope is one asked community's, /app/knock/<host>/ (as public/sw.js reads it), never the member's own. */
const KNOCK_SCOPE_PATH = /^\/app\/knock\/[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?(?::\d{1,5})?\/$/;

/**
 * Sign-out and delete-everything, before the key and the pins go (web push W2's promise, kept for Home's Tell me: review of
 * #3167): every other community this browser keeps a pin for, for this key (each one asked from Home's Find card and told
 * to tell this browser, slice Y2), lets go of it, signed while the key is still here; and every registration this browser
 * keeps for an asked community ends, one a failed Tell me left with no pin among them, so no yes for the account that has
 * gone can arrive here. `own` is the community the web app talks to, which {@link turnOffWebPush} lets go of itself. The
 * DELETEs leave with keepalive (lib/api.ts sendSignedAt), so the reload that follows doesn't cut them. At most STOP_WAIT_MS,
 * beside turnOffWebPush's own. Never throws.
 */
export async function stopEveryTellMeAtHome(identity: BeanPoolIdentity, own: string | null): Promise<void> {
    let pins: WebPushPin[] = [];
    try {
        const all = JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]') as WebPushPin[];
        pins = Array.isArray(all) ? all.filter(p => p && p.publicKey === identity.publicKey && p.origin !== own && typeof p.subId === 'string') : [];
    } catch { /* nothing kept */ }
    for (const pin of pins) forgetWebPushPin(pin.origin, pin.publicKey);
    const work = Promise.allSettled([
        ...pins.map(pin => sendSignedAt('DELETE', pin.origin, WEB_PUSH_PATH, JSON.stringify({ subId: pin.subId }), identity)),
        endEveryKnockRegistration(),
    ]);
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([work, new Promise(resolve => { timer = setTimeout(resolve, STOP_WAIT_MS); })]).catch(() => {});
    clearTimeout(timer);
}

/** Every registration this browser keeps at an asked community's scope ends; the member's own at /app/ stays. */
async function endEveryKnockRegistration(): Promise<void> {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || typeof navigator.serviceWorker.getRegistrations !== 'function') return;
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.allSettled(registrations.filter(r => KNOCK_SCOPE_PATH.test(new URL(r.scope).pathname)).map(endThis));
}

async function subscribeAtTap(origin: string, identity: BeanPoolIdentity, lang: string, env: PushEnv, made: WebPushPin['for'], scope: string = SERVICE_WORKER_SCOPE): Promise<TellMeResult> {
    const place = pushPlace(env);
    if (place.kind === 'home-screen' || place.kind === 'none') return { ok: false, place, reason: 'cannot' };
    if (place.kind === 'blocked') return { ok: false, place, reason: 'blocked' };

    let permission: NotificationPermission;
    try {
        permission = await Notification.requestPermission();
    } catch {
        return { ok: false, place, reason: 'browser' };
    }
    if (permission === 'denied') return { ok: false, place: { kind: 'blocked', phone: place.device === 'phone' }, reason: 'blocked' };
    if (permission !== 'granted') return { ok: false, place, reason: 'dismissed' };

    let registration: ServiceWorkerRegistration;
    try {
        registration = await navigator.serviceWorker.register(SERVICE_WORKER_URL, { scope });
    } catch {
        return { ok: false, place, reason: 'browser' };
    }

    let vapidKey: string;
    let applicationServerKey: Uint8Array;
    try {
        // The key read goes past api.ts, so it asks the version first, as the signed post after it does (lib/node-version-gate.ts).
        const keySignal = AbortSignal.timeout(TIMEOUT_MS);
        await refuseIfNodeTooOld(origin, keySignal);
        const keyRes = await fetch(`${origin}${WEB_PUSH_KEY_PATH}`, { cache: 'no-store', signal: keySignal });
        const keyBody = await keyRes.json().catch(() => null);
        if (!keyRes.ok) {
            const code = typeof keyBody?.code === 'string' ? keyBody.code : null;
            if (code === 'standby' || code === 'no_key') {
                return { ok: false, place, reason: 'refused', status: keyRes.status, code };
            }
            return { ok: false, place, reason: 'key' };
        }
        const rawKey = keyBody?.vapidKey;
        if (typeof rawKey !== 'string' || !rawKey) return { ok: false, place, reason: 'key' };
        vapidKey = rawKey;
        applicationServerKey = fromBase64url(vapidKey);
    } catch (e) {
        if (isNodeTooOldError(e)) return { ok: false, place, reason: 'node_too_old', nodeVersion: e.nodeVersion };
        return { ok: false, place, reason: 'key' };
    }

    let subscription: PushSubscription;
    try {
        // Not navigator.serviceWorker.ready: that waits for a worker over THIS page, and /app is outside the scope /app/.
        const ready = await activated(registration);
        let existing = await ready.pushManager.getSubscription();
        // A subscription to another key (the community's key changed) can't be told by this one: it goes first.
        const current = existing?.options?.applicationServerKey;
        if (existing && current && base64url(new Uint8Array(current)) !== vapidKey) {
            await existing.unsubscribe().catch(() => false);
            existing = null;
        }
        subscription = existing ?? await ready.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: applicationServerKey as BufferSource });
    } catch {
        return { ok: false, place, reason: 'browser' };
    }

    const posted = await postSubscription(origin, identity, subscription, lang, vapidKey, made);
    return posted.ok ? { ok: true, place } : { ok: false, place, ...posted.failure };
}

type PostSubscriptionResult = { ok: true } | { ok: false; failure: WebPushFailure };

/** Gives the node this browser's subscription, signed; pins its answer's notice key, and which tap it was for. */
async function postSubscription(origin: string, identity: BeanPoolIdentity, subscription: PushSubscription, lang: string, vapidKey: string, made: WebPushPin['for']): Promise<PostSubscriptionResult> {
    let body: string;
    try {
        const json = subscription.toJSON();
        body = JSON.stringify({ subscription: { endpoint: json.endpoint, keys: json.keys }, lang });
    } catch {
        return { ok: false, failure: { reason: 'browser' } };
    }
    let res: Response;
    try {
        res = await signedFetchAt('POST', origin, WEB_PUSH_PATH, body, identity);
    } catch (e) {
        if (isNodeTooOldError(e)) return { ok: false, failure: { reason: 'node_too_old', nodeVersion: e.nodeVersion } };
        return { ok: false, failure: { reason: 'network' } };
    }
    const answer = await res.json().catch(() => null);
    if (!res.ok) {
        const code = typeof answer?.code === 'string' ? answer.code : null;
        return { ok: false, failure: { reason: 'refused', status: res.status, code } };
    }
    if (!answer?.success || typeof answer.subId !== 'string') {
        return { ok: false, failure: { reason: 'refused', status: res.status, code: null } };
    }
    writeWebPushPin({
        origin, publicKey: identity.publicKey, subId: answer.subId, pushKey: typeof answer.pushKey === 'string' ? answer.pushKey : null,
        vapidKey: typeof answer.vapidKey === 'string' ? answer.vapidKey : vapidKey, for: made,
    });
    return { ok: true };
}

/** This browser's push subscription at the worker's scope, if a worker was ever registered here; never registers one. */
async function currentSubscription(): Promise<PushSubscription | null> {
    try {
        if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
        const registration = await navigator.serviceWorker.getRegistration(SERVICE_WORKER_SCOPE);
        return (await registration?.pushManager?.getSubscription()) ?? null;
    } catch {
        return null;
    }
}

/**
 * Turn off (Settings), and sign-out or delete-everything (before the key goes): the node lets go of this browser, signed
 * while the key is still here, and the browser's own subscription ends, so nothing more can arrive. At most
 * STOP_WAIT_MS: a sign-out never waits long on a slow node (which lets the row go itself once the key is no member).
 * `stillOurs`, asked after the wait on the node: false, and the browser's subscription is another account's by now, so it
 * stays. Never throws.
 */
const STOP_WAIT_MS = 5_000;
export async function turnOffWebPush(origin: string, identity: BeanPoolIdentity, stillOurs?: () => Promise<boolean>): Promise<void> {
    const pin = readWebPushPin(origin, identity.publicKey);
    const work = (async () => {
        if (pin) await signedFetchAt('DELETE', origin, WEB_PUSH_PATH, JSON.stringify({ subId: pin.subId }), identity).catch(() => null);
        if (stillOurs && !(await stillOurs())) return;
        const subscription = await currentSubscription();
        await subscription?.unsubscribe().catch(() => false);
    })();
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([work, new Promise(resolve => { timer = setTimeout(resolve, STOP_WAIT_MS); })]).catch(() => {});
    clearTimeout(timer);
    forgetWebPushPin(origin, identity.publicKey);
}

/**
 * Settings points the web app at another community's address (Save & Connect, Reset; web push W2 r3): the community it
 * talked to lets go of this browser, and the tap waits on nothing from that community. `origin` is the OLD one, read before
 * the address changed, so the DELETE is signed for that host and sent there. The pin goes at once. The DELETE leaves with
 * keepalive (lib/api.ts sendSignedAt), so the reload that follows doesn't cut it, and its answer is never awaited. The
 * browser's subscription ends too, so the old community can tell this browser nothing more even if the DELETE never gets
 * there (the old community forgets a browser its push service calls gone: apps/server web-push-subscriptions.ts
 * sendWebPushes). Resolves once the DELETE is on its way and the subscription has ended, or after LET_GO_WAIT_MS (a server
 * version not heard yet, a slow browser); with no pin there, at once and with nothing sent. Never throws.
 */
export const LET_GO_WAIT_MS = 1_000;
export async function letGoOfWebPushAt(origin: string, identity: BeanPoolIdentity): Promise<void> {
    const pin = readWebPushPin(origin, identity.publicKey);
    if (!pin) return;
    forgetWebPushPin(origin, identity.publicKey);
    const work = Promise.allSettled([
        sendSignedAt('DELETE', origin, WEB_PUSH_PATH, JSON.stringify({ subId: pin.subId }), identity),
        currentSubscription().then(subscription => subscription?.unsubscribe()),
    ]);
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([work, new Promise(resolve => { timer = setTimeout(resolve, LET_GO_WAIT_MS); })]);
    clearTimeout(timer);
}

/** What Settings → Notifications says for this browser (design §2.3): on, off, or blocked by the browser; or no push here. */
export type WebPushState = 'on' | 'off' | 'blocked' | 'cannot';

export function webPushState(origin: string | null, publicKey: string, env: PushEnv = pushEnv()): WebPushState {
    if (!origin) return 'cannot';
    const place = pushPlace(env);
    if (place.kind === 'blocked') return 'blocked';
    if (place.kind !== 'ok') return 'cannot';
    // A Tell me kept from before the key joined is no Turn on: Off, and Turn on asks for the member's notifications.
    return env.permission === 'granted' && isMemberPin(readWebPushPin(origin, publicKey)) ? 'on' : 'off';
}

/**
 * The community this browser's pushes come from, and its pin is kept under: the node the web app talks to (api.ts
 * `getNodeApiUrl`: the address set in Settings → Sovereign Node Connection, else this page's own), so the node that sends
 * is the one whose key the browser subscribed with and whose notice key a click is checked by. The worker is this page's
 * (public/sw.js): it shows what came and opens this page's /app, which talks to that same node. Null for an address that
 * is no web address: no push, the bell still works.
 */
export function webPushOrigin(nodeApiUrl: string): string | null {
    if (typeof window === 'undefined') return null;
    try {
        const origin = new URL(nodeApiUrl || window.location.origin).origin;
        return /^https?:\/\//.test(origin) ? origin : null;
    } catch {
        return null;
    }
}

// ── The soft ask: the join's last screen and Home's once card (slice N5a) ──────────────────────────────────────────

/**
 * This account's notifications asks and answers in this browser (scratch/fable-design/DESIGN-notify-and-backup-asks-fable-amend2.md
 * §6, §7, §10; slice N5a): core's NotifyAskRecord, the phone's record (apps/native utils/notification-permission.ts) kept
 * here for each key, so another account in this browser starts its own. A new key has none: an empty record.
 */
const NOTIFY_ASK_KEY = 'beanpool_notify_ask';

export function readNotifyAsk(publicKey: string): NotifyAskRecord {
    try {
        return notifyAskRecordFrom(JSON.parse(localStorage.getItem(`${NOTIFY_ASK_KEY}:${publicKey}`) ?? 'null'));
    } catch {
        return {};
    }
}

/** One event into this account's record here (core's markNotifyAsk), keeping the rest. Storage off: not kept. */
export function markNotifyAskHere(publicKey: string, e: NotifyAskEvent, now: number = Date.now()): void {
    try {
        localStorage.setItem(`${NOTIFY_ASK_KEY}:${publicKey}`, JSON.stringify(markNotifyAsk(readNotifyAsk(publicKey), e, now)));
    } catch { /* not kept: the rule reads an older record */ }
}

/**
 * This browser for core's rule (notifyBrowserPhone), read from what it already says and never asking: web push here at
 * all (at the community the app talks to, by feature tests: {@link pushPlace}), its permission, and whether this
 * account's notifications are on here ({@link webPushState}).
 */
export function notifyBrowserHere(publicKey: string | null, env: PushEnv = pushEnv()): NotifyBrowser {
    const origin = webPushOrigin(getNodeApiUrl());
    const place = pushPlace(env);
    return {
        push: !!origin && (place.kind === 'ok' || place.kind === 'blocked'),
        permission: env.permission,
        on: !!publicKey && webPushState(origin, publicKey, env) === 'on',
    };
}

/** Who will ask at Turn on here: the browser, or nobody where it already allows this site (core's notifyBrowserPrompter). */
export function notifyPrompterHere(publicKey: string | null, env: PushEnv = pushEnv()): NotifyPrompter {
    return notifyBrowserPrompter(notifyBrowserHere(publicKey, env));
}

/**
 * Whether the join's last screen shows in this browser now (core's notifyJoinStep): only where web push can reach it, the
 * browser can still ask, and this account's notifications are not on here. `publicKey` null (no account yet, for the
 * dots): a new account's empty record.
 */
export function notifyJoinDueHere(path: NotifyJoinPath, publicKey: string | null, env: PushEnv = pushEnv(), now: number = Date.now()): boolean {
    return notifyJoinStep(path, { record: publicKey ? readNotifyAsk(publicKey) : {}, phone: notifyBrowserPhone(notifyBrowserHere(publicKey, env)), now });
}

/** Whether Home's once card shows for this account here now (core's notifyAsks `once`, the phone's N1h rule). */
export function notifyOnceDueHere(publicKey: string, env: PushEnv = pushEnv(), now: number = Date.now()): boolean {
    return notifyAsks({ record: readNotifyAsk(publicKey), phone: notifyBrowserPhone(notifyBrowserHere(publicKey, env)), now }).once;
}

/**
 * An answer on the join's last screen or Home's once card, kept as core says (notifyOutcomeEvent: on the once card any
 * answer closes it for good, a yes included). The join's screen is kept as met (core's `shown`: its `joinAt` and the day's
 * ask) only WITH its answer, never as it shows: the web's join can't come back to that screen after a reload or a closed tab,
 * where the phone's resumes on it (core notifyAsks `join`: a join killed on it resumes on it). So a join left there
 * unanswered is, on the web as on the phone, an ask still owed, and Home's once card, which core draws only while no join's
 * screen is on record, asks it in the join's place.
 */
function answerAsk(publicKey: string, surface: NotifyAskSurface, e: NotifyAskEvent, now: number = Date.now()): void {
    if (surface === 'join') markNotifyAskHere(publicKey, { type: 'shown', surface: 'join' }, now);
    markNotifyAskHere(publicKey, e, now);
}

export type TurnOnAskResult =
    | { result: 'ok' | 'blocked' | 'dismissed' | 'cannot' }
    | { result: 'failed'; failure: WebPushFailure };

/**
 * "Turn on notifications" on the join's last screen, Home's once card, a named line, or EventReminder: {@link turnOnWebPush}
 * (the browser's own prompt, only inside this tap: nothing is awaited before it), and its answer kept ({@link answerAsk};
 * core's notifyBrowserOutcome): a yes; the browser's no, apart and dated; a prompt closed with no answer (browsers say
 * 'default' then) as a "Later", never a no. A failure after permission keeps nothing and returns its {@link WebPushFailure},
 * so the caller says which side refused and keeps its buttons. Never throws.
 */
export async function turnOnAsk(identity: BeanPoolIdentity, lang: string, surface: NotifyAskSurface, env: PushEnv = pushEnv()): Promise<TurnOnAskResult> {
    const origin = webPushOrigin(getNodeApiUrl());
    if (!origin) {
        const outcome = notifyBrowserOutcome('cannot');
        if (outcome) answerAsk(identity.publicKey, surface, notifyOutcomeEvent(outcome, surface));
        return { result: 'cannot' };
    }
    const a = await turnOnWebPush(origin, identity, lang, env);
    if (a.ok) {
        answerAsk(identity.publicKey, surface, notifyOutcomeEvent('granted', surface));
        return { result: 'ok' };
    }
    if (isWebPushFailure(a)) {
        return { result: 'failed', failure: a };
    }
    const outcome = notifyBrowserOutcome(a.reason);
    if (outcome) answerAsk(identity.publicKey, surface, notifyOutcomeEvent(outcome, surface));
    return { result: a.reason };
}

export async function turnOnFromAsk(identity: BeanPoolIdentity, lang: string, surface: NotifyAskSurface, env: PushEnv = pushEnv()): Promise<NotifyBrowserResult> {
    return (await turnOnAsk(identity, lang, surface, env)).result;
}

/** "Later" on either: dated, never a no ({@link answerAsk}); on the once card it also puts the card away. */
export function laterFromAsk(publicKey: string, surface: NotifyAskSurface): void {
    answerAsk(publicKey, surface, { type: 'later', surface });
}

// ── The named lines and the true lines (slice N5b) ─────────────────────────────────────────────────────────────

/**
 * This browser as core's rule reads a phone (notifyBrowserPhone), from what it already says and never asking: nothing to
 * turn on where web push can't reach it; on where this account's notifications are on here; else it can ask unless the
 * browser blocks the site. The true lines (an event's "⏰ Reminders need notifications on.", What are you into?'s promise)
 * read this, as the phone's read its own answer.
 */
export function notifyPhoneHere(publicKey: string | null, env: PushEnv = pushEnv()): NotifyPhone {
    return notifyBrowserPhone(notifyBrowserHere(publicKey, env));
}

/**
 * A named line at the member's own act (DESIGN-notify-and-backup-asks-fable-amend2.md §6, §12.3 slice N5b; the phone's
 * utils/notification-permission.ts offerNamedLine): whether it may show, by core's rule (notifyAsks `line`: each kind once
 * for this account in this browser, one soft ask a day with one line still allowed on the day of the join's screen, never
 * after the browser's no, never where web push can't reach it or this account's notifications are already on here), and,
 * where it may, kept as shown, which spends its kind and the day. Nothing is asked of the browser.
 */
export function offerNamedLineHere(publicKey: string, kind: NotifyLineKind, env: PushEnv = pushEnv(), now: number = Date.now()): boolean {
    if (!notifyAsks({ record: readNotifyAsk(publicKey), phone: notifyPhoneHere(publicKey, env), now, line: kind }).line) return false;
    markNotifyAskHere(publicKey, { type: 'shown', surface: 'line', line: kind }, now);
    return true;
}

/**
 * Settings → Notifications' Turn off, the member's own (components/WebPushRow.tsx): the choice kept first (core's `off`:
 * Home's once card never asks again for this account here, though the browser still allows the site and would read as
 * able to ask), then {@link turnOffWebPush}. Only this tap: an open that finds the browser forgot the permission
 * (keepWebPushAtOpen) or an account leaving this browser is no choice of the member's, and keeps nothing.
 */
export async function turnOffFromSettings(origin: string, identity: BeanPoolIdentity): Promise<void> {
    markNotifyAskHere(identity.publicKey, { type: 'off' });
    await turnOffWebPush(origin, identity);
}

/**
 * Each time the web app opens for a member (web push W2), with nothing asked and no worker installed:
 * - turned on here before, and the browser now blocks or forgot the permission, or holds no subscription: the node lets go
 *   of this browser (DELETE) and the pin goes; Settings says Blocked or Off;
 * - turned on here and still allowed: the subscription is given again, signed, as the phone registers at every start, so
 *   the language is current and a community that took over from its main server has this browser again.
 * Only for a browser this account turned on here (a pin); never throws. Answers what it did.
 *
 * A Tell me from the waiting page, kept after the key joined (an `asker` pin), is never given again: that post would make
 * the community's row for it the member's (every kind), which only Turn on asks for. It still goes once the browser blocks
 * or forgets the permission.
 */
export type KeepWebPushResult = 'none' | 'dropped' | 'kept' | WebPushFailure;

export async function keepWebPushAtOpen(origin: string, identity: BeanPoolIdentity, lang: string, env: PushEnv = pushEnv()): Promise<KeepWebPushResult> {
    const pin = readWebPushPin(origin, identity.publicKey);
    if (!pin) return 'none';
    const subscription = env.permission === 'granted' ? await currentSubscription() : null;
    if (!subscription) {
        await turnOffWebPush(origin, identity);
        return 'dropped';
    }
    if (!isMemberPin(pin)) return 'none';
    const posted = await postSubscription(origin, identity, subscription, lang, pin.vapidKey, 'member');
    return posted.ok ? 'kept' : posted.failure;
}

/** The request is forgotten in this browser: the community lets go of the browser too, signed while the key is still here. */
export async function stopTellingMe(origin: string, identity: BeanPoolIdentity): Promise<void> {
    const pin = readWebPushPin(origin, identity.publicKey);
    if (!pin) return;
    try {
        await signedFetchAt('DELETE', origin, WEB_PUSH_PATH, JSON.stringify({ subId: pin.subId }), identity);
    } catch { /* the community lets it go when the request closes */ }
    forgetWebPushPin(origin, identity.publicKey);
}

/** The registration once its worker is active (a subscription needs one); at most WORKER_WAIT_MS. */
const WORKER_WAIT_MS = 10_000;
async function activated(registration: ServiceWorkerRegistration): Promise<ServiceWorkerRegistration> {
    const worker = registration.installing ?? registration.waiting;
    if (registration.active || !worker) return registration;
    await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
            worker.removeEventListener?.('statechange', check);
            resolve();
        }, WORKER_WAIT_MS);
        const check = () => {
            if (worker.state === 'activated') {
                clearTimeout(timer);
                worker.removeEventListener?.('statechange', check);
                resolve();
            } else if (worker.state === 'redundant') {
                clearTimeout(timer);
                worker.removeEventListener?.('statechange', check);
                reject(new Error('service worker activation failed'));
            }
        };
        worker.addEventListener('statechange', check);
        check();
    });
    return registration;
}

function base64url(bytes: Uint8Array): string {
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64url(text: string): Uint8Array {
    const s = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(s, c => c.charCodeAt(0));
}

// ── A click on a notice ─────────────────────────────────────────────────────────────────────────────────────────

/**
 * The notice a click brought (public/sw.js puts it in the address's fragment, `#notice=`), checked as the phone's checkTap
 * checks one: signed by the community key pinned at the tap, for this key, recent, and a `join.answered`. `none`: no
 * notice in the address, or one this community signed for this key that is only late (older than core's 7-day lifetime,
 * while the push itself lives up to 28 days) or from a clock that runs slow, which the phone's checkTap also lets pass
 * without a word: the page reads the status as it opens either way; `ok`: the community's own; `forged`: anything else,
 * which opens nothing and shows {@link FORGED_NOTICE_LINE} once.
 */
export function noticeInLocation(hash: string, publicKey: string, pushKey: string | null, now?: number): 'none' | 'ok' | 'forged' {
    const data = noticeInHash(hash);
    if (data === undefined) return 'none';
    const check = checkClickedNotice(data, publicKey, pushKey, now);
    if (check.kind === 'ok') return check.notice.kind === 'join.answered' ? 'ok' : 'forged';
    return check.kind;
}

/** The notice in an address's fragment (`#notice=`, public/sw.js), as it came: undefined with none, null when unreadable. */
export function noticeInHash(hash: string): unknown {
    const m = /(?:^#|&)notice=([^&]*)/.exec(hash);
    if (!m) return undefined;
    try {
        return JSON.parse(decodeURIComponent(m[1]));
    } catch {
        return null;
    }
}

/**
 * A click on a member's notice (web push W2), from the address's fragment or the worker's message: the phone's checkTap
 * (apps/native utils/push-notice-check.ts). Signed by the community key pinned when this browser was turned on, for this
 * account: `ok`, and the app reads where it lands from the node (GET /api/notices/push/:id) and goes there only through
 * its fixed table (components/NeedsYouIcons.tsx goToNoticeTarget). Anything else: `forged`, which opens nothing and shows
 * {@link FORGED_NOTICE_LINE} once. A notice this community signed for this key that is only late, or from a slow clock:
 * `none`, nothing opened and no warning, as the phone does. Nothing here trusts the worker, which only passes on what came.
 */
export function checkClickedNotice(data: unknown, publicKey: string, pushKey: string | null, now?: number):
    { kind: 'ok'; notice: { kind: string; id: string } } | { kind: 'none' } | { kind: 'forged' } {
    if (!pushKey || data === null || data === undefined) return { kind: 'forged' };
    const check = verifyPushNotice(data, { recipient: publicKey, pushKey, ...(now === undefined ? {} : { now }) });
    if (check.ok) return { kind: 'ok', notice: { kind: check.kind, id: check.id } };
    // Core checks the signature before the time: these two come only from a notice this community signed for this key.
    return check.reason === 'too-old' || check.reason === 'from-the-future' ? { kind: 'none' } : { kind: 'forged' };
}

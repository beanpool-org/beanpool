/**
 * A signed POST to the member's own node.
 *
 * Extracted from `keeper-enrolment.ts` rather than copied, because the one interesting line in it
 * is a fix that would not survive being retyped: a stored anchor of `https://node/` would send the
 * request to `https://node//api/...`. When the headers signed `path` on its own, the server verified
 * over `ctx.path`, saw the doubled slash, and every call 401'd with nothing to suggest a URL was the
 * cause. The headers now sign the URL fetched (request binding: its host and its path), so the two
 * can't disagree, but the slash is still trimmed so the request reaches the route it names. Two copies
 * of this function is two chances to lose that.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { readDeleteAnswer, type DeleteAnswer, type DeleteAskNotDone } from '@beanpool/core';
import { buildSignedHeaders } from './crypto';
import type { BeanPoolIdentity } from './identity';
import { isNodeTooOldError } from './node-version-gate';
import { UnsafeNodeAddressError } from './node-url';
import { withoutLanguage } from './request-language';

/**
 * How a signed request goes out. `language: false`: without the member's language, which the fetch wrapper otherwise puts on
 * every request to a community's API (utils/request-language.ts says the one request that asks this, and why).
 */
export interface SignedSendOptions { language?: false }

function sendAs<T extends object>(init: T, options: SignedSendOptions | undefined): T {
    return options?.language === false ? withoutLanguage(init) : init;
}

let _cachedAnchorUrl: string | null = null;

export function getCachedAnchorUrl(): string | null {
    return _cachedAnchorUrl;
}

export function setCachedAnchorUrl(url: string | null): void {
    _cachedAnchorUrl = url ? url.replace(/\/+$/, '') : null;
}

/** The node this member belongs to, or null before one is chosen. */
export async function anchorUrl(): Promise<string | null> {
    const val = await AsyncStorage.getItem('beanpool_anchor_url');
    _cachedAnchorUrl = val ? val.replace(/\/+$/, '') : null;
    return val;
}

export async function signedPost(
    url: string, path: string, body: unknown, identity: BeanPoolIdentity, signal?: AbortSignal, options?: SignedSendOptions,
): Promise<Response> {
    const bodyString = JSON.stringify(body);
    // Covered by "does not double the slash when the stored node URL ends in one" in
    // keeper-enrolment.test.ts — through the real call path rather than against a helper, which
    // is what makes it a regression test for this line rather than for a regex.
    const target = `${url.replace(/\/+$/, '')}${path}`;
    const headers = await buildSignedHeaders(
        'POST', target, bodyString, identity.privateKey, identity.publicKey,
    );
    return fetch(target, sendAs({
        method: 'POST', headers, body: bodyString, ...(signal ? { signal } : {}),
    }, options));
}

/**
 * A signed GET: a read the node answers only for a member (read auth), signed by the key it is about.
 * Empty body, as for {@link signedDelete}. `extra` headers ride along unsigned (an `If-None-Match`).
 */
export async function signedGet(
    url: string, path: string, identity: BeanPoolIdentity, signal?: AbortSignal, extra?: Record<string, string>, options?: SignedSendOptions,
): Promise<Response> {
    const target = `${url.replace(/\/+$/, '')}${path}`;
    const headers = await buildSignedHeaders(
        'GET', target, '', identity.privateKey, identity.publicKey,
    );
    return fetch(target, sendAs({
        method: 'GET', headers: extra ? { ...extra, ...headers } : headers, ...(signal ? { signal } : {}),
    }, options));
}

/**
 * A signed DELETE to the member's own node.
 *
 * The signed message is `${method}\n${path}\n${ts}\n${nonce}\n${body}`, so the verb is part of
 * what is signed — a DELETE route cannot be called with headers built for POST, and the server
 * rejects the mismatch rather than ignoring it. `signedPost` against `router.delete(...)` does
 * not fail loudly either; koa-router simply has no POST at that path, so it 404s.
 *
 * Empty body rather than no body, so the signed body string matches the `''` the server reads
 * for a request that carries none.
 */
export async function signedDelete(
    url: string, path: string, identity: BeanPoolIdentity, signal?: AbortSignal, options?: SignedSendOptions,
): Promise<Response> {
    const target = `${url.replace(/\/+$/, '')}${path}`;
    const headers = await buildSignedHeaders(
        'DELETE', target, '', identity.privateKey, identity.publicKey,
    );
    return fetch(target, sendAs({
        method: 'DELETE', headers, ...(signal ? { signal } : {}),
    }, options));
}

/** How long the member's node has to answer Delete account before the phone stops waiting (PR #1303, 4128119830). */
export const PURGE_TIMEOUT_MS = 20_000;

/**
 * Asks the member's community to delete their account (#99), and says what its answer means (core delete-account.ts
 * `readDeleteAnswer`, the one rule both apps read it by). Only `deleted` lets the caller touch the phone's copy: the route
 * (routes/community.ts, state-engine.ts `purgeMemberSelf`) answers `{ ok: true }` on a delete and on a retry of one, and a
 * captive portal or a proxy answers 200 with its own page (#1303, 4128110186).
 *
 * `no-answer`: the request failed on the way, or nothing came within `timeoutMs` (4128119830: React Native's fetch never
 * gives up by itself). The community may have deleted the account all the same. `not-sent`: the phone itself wouldn't
 * send it. Throws only before anything is sent.
 */
export async function purgeAccountOnNode(
    identity: BeanPoolIdentity, timeoutMs: number = PURGE_TIMEOUT_MS,
): Promise<DeleteAnswer | Extract<DeleteAskNotDone, { kind: 'not-sent' | 'moved' }>> {
    const nodeUrl = await anchorUrl();
    if (!nodeUrl) return { kind: 'moved' };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await signedPost(nodeUrl, '/api/member/purge', { action: 'purge_account' }, identity, controller.signal);
        const body: unknown = await res.json().catch(() => undefined);
        const answer = readDeleteAnswer(res.status, body);
        // A wait that ran out while the body was read is no answer.
        return answer.kind === 'unreadable' && controller.signal.aborted ? { kind: 'no-answer' } : answer;
    } catch (e) {
        if (isNodeTooOldError(e) || e instanceof UnsafeNodeAddressError) return { kind: 'not-sent', reason: e.message };
        return { kind: 'no-answer' };
    } finally {
        clearTimeout(timer);
    }
}

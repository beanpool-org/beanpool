/**
 * Per-node callsign availability + friendly suggestions.
 *
 * Callsigns are unique per community node (case-insensitive). This module talks to
 * the node's `/api/members/callsign-available` endpoint to power the profile
 * wizard's live "✓ available / ✗ taken" hint, and to generate fun alternatives when
 * a name is taken — appending a nature word ("Sarah" → "Sarah Fox") rather than a
 * bare number, and only ever offering variants that are actually free on this node.
 *
 * The server is the authority: it enforces uniqueness on save and rejects a taken
 * rename with 409. These checks are UX only — a slow/offline check returns 'unknown'
 * so the user is never blocked; the server has the final say at publish time.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MEMBER_NAME_MAX } from '@beanpool/core';
import type { BeanPoolIdentity } from './identity';

export type CallsignStatus = 'available' | 'taken' | 'too_short' | 'unknown';

// Friendly, culturally-neutral suffix words (nature / birds / plants). Kept short so
// "<name> <word>" stays well under a member's name (core MEMBER_NAME_MAX). Mixed AU + generic flora
// and fauna to suit the target communities without leaning on any one culture.
const FUN_WORDS = [
    'Fox', 'Wren', 'Maple', 'River', 'Willow', 'Otter', 'Clover', 'Finch', 'Reed',
    'Sage', 'Robin', 'Heron', 'Aspen', 'Fern', 'Lark', 'Cedar', 'Moss', 'Kite',
    'Bay', 'Wattle', 'Rosella', 'Pepper', 'Juniper', 'Hazel', 'Bramble', 'Coral',
    'Pippin', 'Sparrow', 'Banjo', 'Poppy', 'Reef', 'Dingo', 'Galah', 'Jarrah',
];

/**
 * Ask the active node whether `callsign` is free. Returns 'unknown' when the node can't be reached — never blocks.
 * The caller's own current name reads as available (re-confirming your own name): the node takes whose name that is
 * from the request's signature alone (public-routes audit NEW-2: a `?exclude=<key>` parameter told anyone the name
 * behind any key, and the node ignores it). So a check about a key's own name is signed by that key: `signer`, or the
 * app's fetch wrapper, which signs every GET to this phone's own community (utils/node-request-signing.ts). A check
 * signed by `signer` still says `?exclude=` with that same key, for a node that hasn't updated (it reads only the
 * parameter): it names no key but the one in the signature.
 *
 * `signal` drops the request (and reads as 'unknown'): the global community's door stops a check
 * the member has walked away from, or that ran out of time (global-join.ts `checkNameAtDoor`).
 *
 * `signer`: the key joining at the global community's open door signs its own check, so it counts against the door's
 * limiter (20 a minute per key) rather than the 15 a minute every unsigned check from one network shares, which a hall
 * on one Wi-Fi used up on names alone (apps/server routes/community.ts, `joiningAtOpenDoor`).
 */
export async function checkCallsignAvailable(
    callsign: string,
    anchorUrlOverride?: string,
    options: { signal?: AbortSignal; signer?: BeanPoolIdentity } = {},
): Promise<CallsignStatus> {
    const c = callsign.trim();
    if (c.length < 2) return 'too_short';
    try {
        // First-join checks the target node before its URL is stored as the active
        // anchor, so callers can pass it explicitly; otherwise use the active node.
        const anchorUrl = anchorUrlOverride || await AsyncStorage.getItem('beanpool_anchor_url');
        if (!anchorUrl) return 'unknown';
        const own = options.signer ? `?exclude=${encodeURIComponent(options.signer.publicKey)}` : '';
        const path = `/api/members/callsign-available/${encodeURIComponent(c)}${own}`;
        // Loaded when used: signing pulls in the app's crypto, which the wizard's plain checks never need.
        const signed = options.signer ? (await import('./node-post')).signedGet : null;
        // Stopped while that loaded: nothing is sent.
        if (options.signal?.aborted) return 'unknown';
        const res = signed && options.signer
            ? await signed(anchorUrl, path, options.signer, options.signal)
            : await fetch(`${anchorUrl}${path}`, { signal: options.signal });
        if (!res.ok) return 'unknown';
        const data = await res.json();
        if (data?.tooShort) return 'too_short';
        return data?.available ? 'available' : 'taken';
    } catch {
        return 'unknown';
    }
}

/**
 * "<base> <word>" within `maxLength`. When it doesn't fit, the base gives way and the word stays whole:
 * a cut word ("Sarah Jane Smith Jun") is a name nobody would choose. The base is cut between its words
 * where it has a space to cut at ("Sarah Jane Juniper", not "Sarah Jane S Juniper").
 */
export function suggestionFor(base: string, word: string, maxLength = MEMBER_NAME_MAX): string {
    const full = `${base} ${word}`;
    if (full.length <= maxLength) return full;
    let head = base.slice(0, Math.max(0, maxLength - word.length - 1));
    if (base[head.length] !== ' ' && head.includes(' ')) head = head.slice(0, head.lastIndexOf(' '));
    head = head.trim();
    return head ? `${head} ${word}` : word.slice(0, maxLength);
}

/**
 * Build up to `count` available "<base> <word>" suggestions, checked against the
 * node in parallel. Returns [] if the base is empty or nothing free was found in
 * the sampled words (the editable field is the fallback either way).
 *
 * `maxLength` is the longest name the caller will send: the global community's join keeps 20
 * characters, so a longer suggestion would be cut after it was checked, into a name the member
 * never saw.
 *
 * `signal` stops it between chunks and drops the checks in flight, as for `checkCallsignAvailable`.
 */
export async function suggestCallsigns(
    base: string,
    count = 3,
    anchorUrlOverride?: string,
    maxLength = MEMBER_NAME_MAX,
    options: { signal?: AbortSignal; signer?: BeanPoolIdentity } = {},
): Promise<string[]> {
    const clean = base.trim().replace(/\s+/g, ' ');
    if (clean.length < 1) return [];
    const candidates = [...FUN_WORDS]
        .sort(() => Math.random() - 0.5)
        .map((w) => suggestionFor(clean, w, maxLength));
    // Check in small chunks rather than one wide burst, and stop as soon as we have
    // enough free names — a single 8-wide Promise.all can trip the node's per-IP
    // rate limiter (429), especially alongside the live typing check.
    const available: string[] = [];
    for (let i = 0; i < candidates.length && available.length < count && !options.signal?.aborted; i += 3) {
        const chunk = candidates.slice(i, i + 3);
        const results = await Promise.all(
            chunk.map(async (cand) => ({
                cand,
                ok: (await checkCallsignAvailable(cand, anchorUrlOverride, options)) === 'available',
            })),
        );
        for (const r of results) if (r.ok) available.push(r.cand);
    }
    return available.slice(0, count);
}

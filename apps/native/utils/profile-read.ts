/**
 * What another member's profile draws from its read of the node's trust profile (walk of 25 Dec 2026, row D).
 *
 * The invariant (the profile's half of B4, #3452): a read that did not answer is never drawn as an answer. Not a spinner
 * that never ends ("Calculating trust signals..." past 35 s offline), and not a believable member: a key the node holds
 * nobody for never shows a verified tick, "100% Reciprocity Health", Message or "+ Add friend". The ways the read ends:
 *  - `answered`: the node's trust profile (or null: nobody to ask, or the node's own refusal, as db.ts getTrustProfile
 *    answers it): drawn as before;
 *  - `notFound`: the node's own 404 in its JSON ("Member not found", in the language the phone asked in): the profile says
 *    that, plainly, with no tick and no actions; never "couldn't reach" with a Try again that can't clear it;
 *  - `failed`: no answer (no network, the read's deadline, a gateway's page, a refusal with no words): "Couldn't reach your
 *    community. Check your connection and try again." with Try again (components/ReadFailed.tsx);
 *  - `reading`: asked, not ended yet.
 * The web's twin is apps/pwa/src/pages/PublicProfilePage.tsx (nodeAnswered).
 */
export type TrustRead =
    | { kind: 'reading' }
    | { kind: 'answered' }
    | { kind: 'notFound'; words: string }
    | { kind: 'failed' };

/** What a trust-profile read that threw means: the node's own "not found" (its 404 with its words), or no answer. */
export function trustReadOutcome(e: unknown): TrustRead {
    const err = e as { status?: unknown; nodeAnswered?: unknown; nodeMessage?: unknown; message?: unknown } | null;
    if (err && err.status === 404 && err.nodeAnswered === true) {
        const said = typeof err.nodeMessage === 'string' && err.nodeMessage.trim() ? err.nodeMessage : err.message;
        if (typeof said === 'string' && said.trim()) return { kind: 'notFound', words: said.trim() };
    }
    return { kind: 'failed' };
}

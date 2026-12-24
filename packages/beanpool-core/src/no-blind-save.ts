/**
 * A value the app did not read is never saved back (bug + UX sweep B1, 23 Dec 2026: S1, S2, S3).
 *
 * The node reads a field it is not sent as "unchanged", and an explicit null or '' as "clear it"
 * (apps/server/src/engine/members.ts updateProfile; each notification setting is its own row, written only when named).
 * So a Save that sends a field the member never touched, from a read that failed or from a copy that is out of date,
 * wipes or reverts it on the node. The rule both apps keep:
 *
 *  - A form whose read failed says so with Try again and offers no Save, never the defaults as if they were read
 *    (`ReadState` 'failed': web Edit profile, the web profile wizard, both apps' notification settings).
 *  - A Save sends only what the member changed from what the form showed (`profileChangesToSend`). The phone's Edit
 *    profile sends by what the member touched (apps/native/app/(tabs)/settings.tsx editedRef), the same rule.
 *  - A switch or tick saves its own key alone, and a save that fails puts it back to what the node holds and says
 *    "Not saved" (`settingSaver`).
 */

/** Where a form's read stands: only 'read' may show what it read, and only 'read' may save. */
export type ReadState = 'loading' | 'read' | 'failed';

/** How a member shares their contact details: the value and who may see it. */
export interface ContactShare {
    value: string;
    visibility: 'hidden' | 'trade_partners' | 'community' | 'friends';
}

/** The profile fields an Edit profile Save may carry. A field left out is one the node keeps as it is. */
export interface ProfileFields {
    avatar?: string | null;
    bio?: string;
    contact?: ContactShare | null;
}

function sameContact(a: ContactShare | null, b: ContactShare | null): boolean {
    if (a === null || b === null) return a === b;
    return a.value === b.value && a.visibility === b.visibility;
}

/**
 * What a Save sends of `now`: each field the form holds (`now` names it) whose value differs from what the form showed
 * when it was read (`shown`). `shown` null: the read failed or has not answered, so nothing may be sent (null back).
 *
 * The photo goes only when it changed: a new one picked (its value), or Remove photo (null). The bio goes when it was
 * edited ('' when emptied). The contact goes when its value or who sees it changed (null when emptied).
 */
export function profileChangesToSend(shown: ProfileFields | null, now: ProfileFields): ProfileFields | null {
    if (shown === null) return null;
    const send: ProfileFields = {};
    if (now.avatar !== undefined && (now.avatar ?? null) !== (shown.avatar ?? null)) send.avatar = now.avatar;
    if (now.bio !== undefined && now.bio !== (shown.bio ?? '')) send.bio = now.bio;
    if (now.contact !== undefined && !sameContact(shown.contact ?? null, now.contact)) send.contact = now.contact;
    return send;
}

/** How one setting's save ended: kept, refused (shown back as it was), or overtaken by a newer tap on the same key. */
export type SettingSaveResult = { saved: true } | { saved: false; error: unknown } | { saved: false; overtaken: true };

/** A node's own way of saying a write failed without an error status (POST /api/members/preferences `{ success: false }`). */
function refusedInBody(answer: unknown): boolean {
    return !!answer && typeof answer === 'object' && (answer as { success?: unknown }).success === false;
}

/** One key's saves as the saver knows them. */
interface KeyState {
    /** The newest tap's number. */
    turn: number;
    /** How many of this key's saves have not answered yet. */
    out: number;
    /** The value the node is known to hold: as shown when no save was out, then the newest tap the node took. */
    held: unknown;
    /** The newest tap `held` stands for: a tap at or below it that is taken later never moves `held`. */
    heldTurn: number;
    /** The newest tap has answered and failed, so the switch shows `held`. */
    newestFailed: boolean;
}

/**
 * One screen's saver for settings saved on the spot (switches, ticks). Each call shows `next` and sends
 * `{ [key]: next }` and nothing else.
 *
 * Once a key's saves have all answered, its switch shows what the node holds: the newest tap the node took, or what
 * was shown before the taps when it took none (taps reach the node in the order they were made). So a failure puts the
 * switch back to that value, never to the value it showed at this tap, which can be an earlier tap's that was never
 * saved (two taps while the first was out, both failed: review of #3448). The newest tap's failure answers
 * `{ saved: false, error }` for the screen to say "Not saved". A tap on the same key made while this one was out is the
 * one that counts: this one's failure leaves the switch alone and answers `overtaken` (nothing to say). An older tap
 * taken after the newest one failed is what the node holds then, so the switch shows it.
 */
export function settingSaver() {
    const keys = new Map<string, KeyState>();
    return async function saveSetting<V>(options: {
        key: string;
        before: V;
        next: V;
        show: (value: V) => void;
        send: (one: Record<string, V>) => Promise<unknown>;
    }): Promise<SettingSaveResult> {
        const { key, before, next, show, send } = options;
        let state = keys.get(key);
        if (!state) {
            state = { turn: 0, out: 0, held: before, heldTurn: 0, newestFailed: false };
            keys.set(key, state);
        }
        // No save of this key is out: what the switch shows is what the node holds (as read, or as last taken).
        if (state.out === 0) {
            state.held = before;
            state.heldTurn = state.turn;
        }
        const turn = ++state.turn;
        state.out += 1;
        state.newestFailed = false;
        show(next);
        let failure: { error: unknown } | null = null;
        try {
            const answer = await send({ [key]: next });
            if (refusedInBody(answer)) failure = { error: new Error() };
        } catch (error) {
            failure = { error };
        }
        state.out -= 1;
        const newest = state.turn === turn;
        if (!failure) {
            // Taken. An older tap taken after a newer one never stands for what the node holds.
            if (turn > state.heldTurn) {
                state.held = next;
                state.heldTurn = turn;
                // The newest tap already failed and put the switch back: this older tap, taken since, is what the node holds.
                if (!newest && state.newestFailed) show(next);
            }
            return { saved: true };
        }
        if (!newest) return { saved: false, overtaken: true };
        state.newestFailed = true;
        show(state.held as V);
        return { saved: false, error: failure.error };
    };
}

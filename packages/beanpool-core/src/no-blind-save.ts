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
 *  - A switch or tick saves its own key alone, and a save that fails puts it back and says "Not saved" (`settingSaver`).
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

/**
 * One screen's saver for settings saved on the spot (switches, ticks). Each call shows `next`, sends `{ [key]: next }`
 * and nothing else, and on a failure shows `before` again and answers `{ saved: false, error }` for the screen to say
 * "Not saved". A tap on the same key made while this one was out is the one that counts: this one's failure then leaves
 * the switch alone and answers `overtaken` (nothing to say).
 */
export function settingSaver() {
    const turns = new Map<string, number>();
    return async function saveSetting<V>(options: {
        key: string;
        before: V;
        next: V;
        show: (value: V) => void;
        send: (one: Record<string, V>) => Promise<unknown>;
    }): Promise<SettingSaveResult> {
        const { key, before, next, show, send } = options;
        const turn = (turns.get(key) ?? 0) + 1;
        turns.set(key, turn);
        show(next);
        try {
            const answer = await send({ [key]: next });
            if (refusedInBody(answer)) throw new Error();
            return { saved: true };
        } catch (error) {
            if (turns.get(key) !== turn) return { saved: false, overtaken: true };
            show(before);
            return { saved: false, error };
        }
    };
}

import { isContactChange, type ContactChange, type PendingProfileChange } from './pending-profile-sync';

/**
 * The bio and contact on the member's own profile in a community: what the phone's row keeps of them, what a publish
 * sends, and what the phone takes from the community (walk 25 Dec 2026, row F).
 *
 * The rule, everywhere on the phone:
 *   1. A field changes only by the member's own Save, or by what the community says it holds.
 *   2. "Not sent" is never "cleared". A field a change leaves out keeps what it holds; an emptied one is written empty
 *      ('' for the bio, '' and 'hidden' for the contact, as Settings' Save writes it).
 *   3. A publish carries only what the member changed there and the community has not taken yet (the change waiting for
 *      that community, utils/pending-profile-sync.ts), never the phone's copy of the rest: that copy may be older than
 *      the community's (a bio changed on the web), and sending it put the old words back over the new.
 *   4. What waits to be sent stands over the community's answer until the community takes it, so a refresh never puts
 *      the old words back on the phone either.
 * Never save a value that wasn't read (#3448): a publish sends nothing it did not get from a Save.
 */

/** The row's own columns a change writes; a column left out keeps what the row holds. */
export interface OwnProfileColumns {
    bio?: string;
    contact_value?: string;
    contact_visibility?: string;
}

/** A contact change as the row keeps it: emptied is '' and 'hidden', as Settings' Save writes it. Undefined: none. */
export function contactColumns(contact: ContactChange | null | undefined): Pick<OwnProfileColumns, 'contact_value' | 'contact_visibility'> {
    if (contact === undefined) return {};
    return contact ? { contact_value: contact.value, contact_visibility: contact.visibility } : { contact_value: '', contact_visibility: 'hidden' };
}

/** What a publish to a community carries of the bio and contact: what waits there for it, and nothing else. */
export function bioAndContactToSend(waiting: PendingProfileChange | null | undefined): { bio?: string; contact?: ContactChange | null } {
    if (!waiting || waiting.chosenOnly) return {};
    return {
        ...(waiting.bio !== undefined ? { bio: waiting.bio } : {}),
        ...(waiting.contact !== undefined ? { contact: waiting.contact } : {}),
    };
}

/**
 * The member's own bio and contact as the community holds them (GET /api/profile/<own key>, signed by that key, which
 * shows the member their own contact whoever else may see it), as the row's columns: each one that waits to be sent
 * there is left out, so the member's own change stands until the community takes it. Null when the answer is not the
 * member's own profile, or not in the shape the node gives it: nothing is written then.
 */
export function columnsFromNode(answer: unknown, publicKey: string, waiting: PendingProfileChange | null | undefined): OwnProfileColumns | null {
    if (!answer || typeof answer !== 'object') return null;
    const a = answer as { publicKey?: unknown; bio?: unknown; contact?: unknown };
    // The node's key is in its one spelling, lower case (apps/server engine/member-key.ts).
    if (typeof a.publicKey !== 'string' || a.publicKey.toLowerCase() !== publicKey.toLowerCase()) return null;
    if (typeof a.bio !== 'string') return null;
    if (a.contact !== null && !isContactChange(a.contact)) return null;
    const holdsWaiting = waiting && !waiting.chosenOnly ? waiting : null;
    return {
        ...(holdsWaiting?.bio === undefined ? { bio: a.bio } : {}),
        ...(holdsWaiting?.contact === undefined ? contactColumns(a.contact as ContactChange | null) : {}),
    };
}

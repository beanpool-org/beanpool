/**
 * "Send Beans" on an enterprise's page (scratch/fable-design/DESIGN-stall-consignment-fable.md §5.2 rows c1 and d, §6 slice 3).
 * Marty, 26 Nov 2026, question 3: "A plain 'Send Beans' button on every enterprise's page, and nothing more. No 'swap', no word
 * about cash." It opens the member's existing Send with the enterprise as the recipient: the same amount box, the same locks
 * (one finished trade; Beans held only, never the credit line), the same words, the node's answer. Nothing here moves Beans.
 *
 * What the node does with a send to an enterprise, measured and pinned in apps/server/src/test-enterprise-take-up.ts §16: fee 0;
 * the sender's held Beans only; its keepers may send their own; a paused enterprise and one winding up take it; a wound-up one
 * (status 'completed') refuses it, so the button is not shown there (never a button that always fails).
 */

/** The enterprise status the node refuses a send to (state-engine transfer(): "Enterprise has wound up — account closed"). */
export const ENTERPRISE_WOUND_UP = 'completed';

/** What the enterprise's page knows when it decides. */
export interface EnterpriseSendReader {
    /** This app holds a key for the reader. */
    signedIn: boolean;
    /** The node gave this reader a member's page (shopfront readsAsMember): a member of this community, never a visitor or guest. */
    memberView: boolean;
    /** Beans are live for this reader here (the node's features: not off, not the worldwide community's preview). */
    beansLive: boolean;
    /** The page shows Example Valley's sample enterprise, not a real one: nothing there can be sent to. */
    sample: boolean;
    /** The node's own read of the enterprise, once it is in: its key and status. Null until then. */
    enterprise: { publicKey?: unknown; status?: unknown } | null | undefined;
    /** The reader's own key. */
    me?: string | null;
}

/**
 * Whether the page offers its reader "Send Beans": a signed-in member of this community, where Beans are live, on a real
 * enterprise the node has read and would take a send to (not wound up). A keeper of it is offered it too (they may give their
 * own Beans to it, as the node allows). Whether the reader can send yet is not asked here: the Send form says so, in its words.
 */
export function enterpriseSendOffered(r: EnterpriseSendReader): boolean {
    if (!r.signedIn || !r.memberView || !r.beansLive || r.sample) return false;
    const e = r.enterprise;
    if (!e || typeof e.publicKey !== 'string' || !e.publicKey) return false;
    if (r.me && e.publicKey === r.me) return false;
    return e.status !== ENTERPRISE_WOUND_UP;
}

/**
 * The recipient as the Send form names an enterprise: its name and logo as the node's own read of it says, by its key. Never
 * from a route or a link (review of #3243: no money screen names anyone from the address). Null for anything that is not an
 * enterprise the node would take a send to, so the form opens on nobody rather than on a name it cannot vouch for.
 */
export function enterpriseSendRecipient(
    key: string,
    detail: { publicKey?: unknown; name?: unknown; callsign?: unknown; avatar?: unknown; status?: unknown } | null | undefined,
): { publicKey: string; name: string; avatarUrl: string | null } | null {
    if (!detail || detail.publicKey !== key || detail.status === ENTERPRISE_WOUND_UP) return null;
    const name = typeof detail.name === 'string' && detail.name.trim() ? detail.name
        : typeof detail.callsign === 'string' && detail.callsign.trim() ? detail.callsign : '';
    if (!name) return null;
    const avatarUrl = typeof detail.avatar === 'string' && detail.avatar ? detail.avatar : null;
    return { publicKey: key, name, avatarUrl };
}

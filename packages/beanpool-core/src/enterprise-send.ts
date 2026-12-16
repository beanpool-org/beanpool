/**
 * "Send Beans" on an enterprise's page (scratch/fable-design/DESIGN-stall-consignment-fable.md §5.2 rows c1 and d, §6 slice 3).
 * Marty, 26 Nov 2026, question 3: "A plain 'Send Beans' button on every enterprise's page, and nothing more. No 'swap', no word
 * about cash." It opens the member's existing Send with the enterprise as the recipient: the same amount box, the same locks
 * (one finished trade; Beans held only, never the credit line), the same words, the node's answer. Nothing here moves Beans.
 *
 * WHICH ENTERPRISES (Marty, 3 Dec 2026, on #3419's review question: "active enterprises only"): only one open for trade, by
 * the node's own read of it (routes/treasury.ts GET /api/treasury/:t): `status` 'active', `paused` false, `lifecycle`
 * 'ongoing' and no `goalAmount_c`. So never a paused one (the node's read keeps status 'active' and sets `paused`), one
 * winding up or wound up ('winding_up', 'completed'), a Commons project still proposed or turned down ('proposed',
 * 'rejected'), a funded one ('funded'), one suspended, disabled or gone ('suspended', 'disabled', 'pruned', 'deleted'), and
 * never a project (lifecycle 'bounded', or a goal): a gift there does not count toward its goal, is not given back when the
 * goal is missed, and blocks its Cancel until it is swept out (db.ts deleteCrowdfundProject). Pledge is how a member gives to
 * a project. Anything the node's read does not say plainly (a field missing, a status this list has never seen) is not open.
 *
 * Both layers draw this one rule: the apps offer the button by it (enterpriseSendOffered, enterpriseSendRecipient), and the
 * node refuses a member's own send (POST /api/ledger/transfer) to an enterprise it would not offer (routes/community.ts), in
 * the words enterpriseSendRefusal picks. Never a button that fails, and never a send the button would not offer. Pinned in
 * apps/server/src/test-enterprise-take-up.ts §16.
 */

/** The node's read of an enterprise, as far as this rule reads it: the fields GET /api/treasury/:t gives, by those names. */
export interface EnterpriseOpenRead {
    status?: unknown;
    paused?: unknown;
    lifecycle?: unknown;
    goalAmount_c?: unknown;
}

/**
 * Why an enterprise takes no send: 'project', a project otherwise open (Pledge is how a member gives to it); 'not_open',
 * anything else that is not open for trade (paused, winding up, wound up, proposed, suspended, an unknown status). Null: it
 * is open for trade, and takes a member's send.
 */
export type EnterpriseSendRefusal = 'project' | 'not_open';

export function enterpriseSendRefusal(e: EnterpriseOpenRead | null | undefined): EnterpriseSendRefusal | null {
    if (!e || e.status !== 'active' || e.paused !== false) return 'not_open';
    if (e.lifecycle === 'bounded' || typeof e.goalAmount_c === 'number') return 'project';
    if (e.lifecycle !== 'ongoing' || e.goalAmount_c !== null) return 'not_open';
    return null;
}

/** An enterprise open for trade, which takes a member's send (Marty, 3 Dec 2026: "active enterprises only"). */
export function enterpriseTakesSend(e: EnterpriseOpenRead | null | undefined): boolean {
    return enterpriseSendRefusal(e) === null;
}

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
    /** The node's own read of the enterprise, once it is in, passed through unchanged: its key and what enterpriseTakesSend reads. Null until then. */
    enterprise: ({ publicKey?: unknown } & EnterpriseOpenRead) | null | undefined;
    /** The reader's own key. */
    me?: string | null;
}

/**
 * Whether the page offers its reader "Send Beans": a signed-in member of this community, where Beans are live, on a real
 * enterprise the node has read and that is open for trade (enterpriseTakesSend). A keeper of it is offered it too (they may
 * give their own Beans to it, as the node allows). Whether the reader can send yet is not asked here: the Send form says so,
 * in its words.
 */
export function enterpriseSendOffered(r: EnterpriseSendReader): boolean {
    if (!r.signedIn || !r.memberView || !r.beansLive || r.sample) return false;
    const e = r.enterprise;
    if (!e || typeof e.publicKey !== 'string' || !e.publicKey) return false;
    if (r.me && e.publicKey === r.me) return false;
    return enterpriseTakesSend(e);
}

/**
 * The recipient as the Send form names an enterprise: its name and logo as the node's own read of it says, by its key. Never
 * from a route or a link (review of #3243: no money screen names anyone from the address). Null for anything that is not an
 * enterprise open for trade (enterpriseTakesSend), so the form opens on nobody rather than on one the node would refuse.
 */
export function enterpriseSendRecipient(
    key: string,
    detail: ({ publicKey?: unknown; name?: unknown; callsign?: unknown; avatar?: unknown } & EnterpriseOpenRead) | null | undefined,
): { publicKey: string; name: string; avatarUrl: string | null } | null {
    if (!detail || detail.publicKey !== key || !enterpriseTakesSend(detail)) return null;
    const name = typeof detail.name === 'string' && detail.name.trim() ? detail.name
        : typeof detail.callsign === 'string' && detail.callsign.trim() ? detail.callsign : '';
    if (!name) return null;
    const avatarUrl = typeof detail.avatar === 'string' && detail.avatar ? detail.avatar : null;
    return { publicKey: key, name, avatarUrl };
}

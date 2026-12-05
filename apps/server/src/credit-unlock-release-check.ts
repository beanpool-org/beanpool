/**
 * The credit-unlock release check (DESIGN-credit-unlock-offer-fable.md §5, FO0): given a node's database, how many
 * members would have a SMALLER usable credit figure under the new rule (credit someone gave you opens with your first
 * shared Offer, for good) than under the old one (it opened while one Offer was live). Expected: none, but for the two
 * edge cases the new rule names (§1.5): a member whose only live Offer is to one named person, and one whose only live
 * Offer here is a listing pulled from a linked community under their own key. Today each opens their gift; after FO0,
 * neither does. Credit earned by trading is untouched (D7), so it is never part of a difference here.
 *
 * It READS ONLY: the file is opened read-only (SQLite refuses any write through that handle) and nothing is written
 * anywhere. It prints COUNTS ONLY: never a name, a key or a figure of one member.
 *
 * Run it on a copy of the test node's state.db before a deploy (on a live node only with Marty's word):
 *   pnpm --filter @beanpool/core build && pnpm --filter @beanpool/engine build
 *   npx tsx apps/server/src/credit-unlock-release-check.ts /path/to/state.db
 * Inside a node's container (the image carries the built server):
 *   node dist/credit-unlock-release-check.js /data/state.db
 * Exit 0 on a node's database; the counts are the answer. Exit 2: no file, it would not open read-only, or it is not a
 * node's database.
 */
import Database from 'better-sqlite3';
import { pathToFileURL } from 'node:url';
import { offerCapForCount, usableAllowance } from '@beanpool/core';
import { creditCap, getMemberTrustProfile, liveOfferCount, sharedOffer } from '@beanpool/engine';

type Db = InstanceType<typeof Database>;

export interface ReleaseCheckCounts {
    /** Members (not enterprises) the node keeps. */
    members: number;
    /** Members holding credit someone gave them (a vouch, a member's credit-line gift, the known floor). */
    withGift: number;
    /** Of those, ones whose gift now waits on a first shared Offer. */
    giftWaiting: number;
    /** Members whose usable figure is SMALLER under the new rule: the number the release turns on. */
    smaller: number;
    /** Of `smaller`: with a live Offer to one named person. */
    smallerDirect: number;
    /** Of `smaller`: with a live listing pulled from a linked community under their own key. */
    smallerPulled: number;
    /** Of `smaller`: neither edge case (expected 0; anything here is a defect to look at before the deploy). */
    smallerOther: number;
    /** Members whose usable figure is LARGER (a gift that opens on an Offer shared before, now sold or paused; a keeper's). */
    larger: number;
}

/** A member's usable floor (≤ 0) as the node works it out, the old way or the new. The engine's own reads, no writes. */
function usableFloorOf(db: Db, pk: string, rule: 'old' | 'new'): number {
    const { floor, knownGrant, roomHeld, otherAllowance } = getMemberTrustProfile(db, pk);
    const liveOffers = liveOfferCount(db, pk);
    if (knownGrant <= 0 && roomHeld <= 0) return Math.max(floor, -offerCapForCount(liveOffers));
    // The old rule: the gift opened while one Offer was live (core usableAllowance before FO0). The new: once shared.
    const shared = rule === 'old' ? liveOffers >= 1 : sharedOffer(db, pk).shared;
    return Math.max(floor, -usableAllowance({ knownGrant, roomHeld, otherAllowance, cap: creditCap(db), liveOffers, shared }));
}

/** The counts, read from `db`. A system admin's key is exempt on the node and unknown here: it may be counted, at most once. */
export function releaseCheckCounts(db: Db): ReleaseCheckCounts {
    const out: ReleaseCheckCounts = { members: 0, withGift: 0, giftWaiting: 0, smaller: 0, smallerDirect: 0, smallerPulled: 0, smallerOther: 0, larger: 0 };
    const liveEdge = db.prepare(`SELECT
            MAX(COALESCE(audience_scope, 'public') = 'direct') AS direct,
            MAX(origin_node IS NOT NULL) AS pulled
        FROM posts WHERE author_pubkey = ? AND type = 'offer' AND shown_from_host IS NULL AND active = 1
            AND (status = 'active' OR (status = 'pending' AND lendable = 1))`);
    const keys = db.prepare("SELECT public_key FROM members WHERE COALESCE(is_treasury, 0) = 0").pluck().all() as string[];
    for (const pk of keys) {
        out.members++;
        const { knownGrant, roomHeld } = getMemberTrustProfile(db, pk);
        if (knownGrant + Math.max(0, roomHeld) <= 0) continue;
        out.withGift++;
        if (!sharedOffer(db, pk).shared) out.giftWaiting++;
        const before = usableFloorOf(db, pk, 'old');
        const after = usableFloorOf(db, pk, 'new');
        if (after > before) {
            out.smaller++;
            const edge = liveEdge.get(pk) as { direct: number | null; pulled: number | null } | undefined;
            if (edge?.direct) out.smallerDirect++;
            if (edge?.pulled) out.smallerPulled++;
            if (!edge?.direct && !edge?.pulled) out.smallerOther++;
        } else if (after < before) out.larger++;
    }
    return out;
}

function main(file: string | undefined): void {
    if (!file) {
        console.error('usage: credit-unlock-release-check <path to state.db>');
        process.exit(2);
    }
    let db: Db;
    try {
        db = new Database(file, { readonly: true, fileMustExist: true });
    } catch (e) {
        console.error(`✗ the database did not open read-only (${e instanceof Error ? e.message : String(e)})`);
        process.exit(2);
    }
    let c: ReleaseCheckCounts;
    try {
        c = releaseCheckCounts(db);
    } catch (e) {
        console.error(`✗ not read as a node's database (${e instanceof Error ? e.message : String(e)})`);
        process.exit(2);
    } finally {
        db.close();
    }
    console.log('Credit-unlock release check (read only, counts only)');
    console.log(`  members                                  ${c.members}`);
    console.log(`  holding credit someone gave them         ${c.withGift}`);
    console.log(`  of those, waiting on a first Offer       ${c.giftWaiting}`);
    console.log(`  usable figure SMALLER under the new rule ${c.smaller}`);
    console.log(`    with a live Offer to one named person  ${c.smallerDirect}`);
    console.log(`    with a live listing pulled from a linked community ${c.smallerPulled}`);
    console.log(`    neither (expected 0)                   ${c.smallerOther}`);
    console.log(`  usable figure LARGER under the new rule  ${c.larger}`);
    if (c.smallerOther > 0) console.log('✗ a smaller figure outside the two named cases: look before the deploy');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv[2]);

/**
 * How many members have blocked someone: a number for the people who look after the community, never who (design
 * scratch/fable-design/DESIGN-web-phone-parity-2612-fable.md §2.5, slice R3; DECIDED 27 Dec 2026). A block files no report
 * (slices R1 and R2), so without this nobody would see that several members walked away from the same person.
 *
 *   blockedByCounts(keys, reader)   the number for each of these members, as `reader` may see it
 *   tellOwnersOfBlocks(cb, now)     the hourly look (state-engine.ts runMarketplaceHygiene): one bell notice at 3 in 30 days
 *   moveBlockNotice(old, new)       a re-key: the mark that says the notice went follows the person
 *
 * ## Who counts
 *
 * One for each different member here who has them blocked now: an active member, not a visitor's row, a suspended or a
 * removed member. An unblock takes one off. The number is exact: 1 shows 1 (the design sets no floor), so in a small
 * community a moderator may guess who. The Block sheet tells the member of the count before they block anyone (core
 * member-report.ts blockCountLine).
 *
 * ## Who reads the number
 *
 * Owners and admins on the members' list and the reports, moderators on the reports: people signed in to Settings by their
 * own key (routes/admin.ts blockCountReader). **Never about themself:** the row or report of the person reading carries no
 * number at all, whatever it would be, so they can't tell none from many. No automation token, no assistant (/mcp), no
 * member's app, no profile and no linked community gets it: only those routes in routes/admin.ts call this.
 *
 * ## The notice
 *
 * When {@link BLOCK_NOTICE_AT} different members have blocked the same person within {@link BLOCK_NOTICE_DAYS} days: a row
 * in the bell of each owner and admin (`owner.blocks`), no push, that says who and how many and opens their profile. It
 * offers no Freeze and changes nothing for the person.
 *
 * - **Never who, nor a hint of it:** the row holds the blocked person and the number. The look is hourly, not at the third
 *   block, so the time a notice comes doesn't point at whoever was in the app just then.
 * - **Never to the person themself,** when they are an owner or an admin. With nobody else to tell, nothing is marked, and a
 *   later owner or admin hears it while it still holds.
 * - **Once per person in 30 days:** the mark, `{ "<their key>": "<when>" }` in node_config `block_notices`, written with the
 *   notice; a mark goes when it is 30 days old. It names who was blocked and when the owners were told, never a blocker. It
 *   travels with the community's settings (config/community-settings.ts) to the community's own standby, so a server that takes
 *   over doesn't tell the owners again, and to no other community.
 * - **At most {@link BLOCK_NOTICES_A_DAY} people a day,** the most blocked first: three members who block everyone can't fill
 *   the owners' bells. The rest wait for the next day while it still holds; the number on the list shows at once.
 *
 * An enterprise's row shows the number, and no notice goes about it: nobody opens an enterprise as a person. Everything
 * here only reads member_blocks. The log line says how many people the owners were told about, and no name or key.
 */
import { db } from '../db/db.js';
import { getNodeRole } from './sync.js';
import { NODE_ROLE_ACTS } from './node-roles.js';
import { word, wordsFor, type PushNoticeKind } from '@beanpool/core';

const { t: tr, tn: trn } = wordsFor('en');

/** How many different members, within how many days, make one notice (design §2.5). */
export const BLOCK_NOTICE_AT = 3;
export const BLOCK_NOTICE_DAYS = 30;
/** The most people the owners are told about in a day (the header). */
export const BLOCK_NOTICES_A_DAY = 5;
/** The marks, in node_config (config/community-settings.ts carries them to the community's own standby). */
export const BLOCK_NOTICES_KEY = 'block_notices';

const DAY_MS = 86_400_000;
const WINDOW_MS = BLOCK_NOTICE_DAYS * DAY_MS;
const KEY = /^[0-9a-f]{64}$/;
/** More marks than 30 days of notices can leave, a re-key's included. */
const MARKS_MAX = 400;

const TITLE = word('Blocked by several members');

/** An active member here: whose block counts, and about whom a notice may go (the same rule as a role that acts). */
const ACTIVE = (m: string) => `${m}.status = 'active' AND ${m}.is_visitor = 0`;

/**
 * How many members have blocked each of `keys`, as `reader` (the key of the person signed in to Settings) may see it: every
 * key asked about gets its number, 0 included, except the reader's own, which is left out. No reader, no numbers.
 */
export function blockedByCounts(keys: Iterable<string | null | undefined>, reader: string | null): Map<string, number> {
    const counts = new Map<string, number>();
    if (!reader) return counts;
    for (const key of keys) if (key && key !== reader) counts.set(key, 0);
    if (counts.size === 0) return counts;
    const rows = db.prepare(`SELECT b.blocked_pubkey AS pk, COUNT(*) AS n
        FROM member_blocks b JOIN members who ON who.public_key = b.owner_pubkey
        WHERE b.blocked_pubkey IN (SELECT value FROM json_each(?)) AND ${ACTIVE('who')}
        GROUP BY b.blocked_pubkey`).all(JSON.stringify([...counts.keys()])) as { pk: string; n: number }[];
    for (const r of rows) counts.set(r.pk, r.n);
    return counts;
}

// ── The notice ──────────────────────────────────────────────────────────────────────────────────────────────────

/** Whose notice went, and when: member key to ISO time. */
export type BlockNoticeMarks = Record<string, string>;

/** The marks as stored, or null when they aren't ones this file writes. */
export function parseBlockNotices(value: unknown): BlockNoticeMarks | null {
    if (typeof value !== 'string' || value.length > MARKS_MAX * 100) return null;
    let v: unknown;
    try { v = JSON.parse(value); } catch { return null; }
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    const entries = Object.entries(v as Record<string, unknown>);
    if (entries.length > MARKS_MAX || !entries.every(([k, at]) => KEY.test(k) && typeof at === 'string' && at.length <= 40 && Number.isFinite(Date.parse(at)))) return null;
    return Object.fromEntries(entries) as BlockNoticeMarks;
}

function readMarks(): BlockNoticeMarks {
    return parseBlockNotices(db.prepare("SELECT value FROM node_config WHERE key = 'block_notices'").pluck().get()) ?? {};
}

function writeMarks(marks: BlockNoticeMarks): void {
    if (Object.keys(marks).length === 0) db.prepare("DELETE FROM node_config WHERE key = 'block_notices'").run();
    else db.prepare("INSERT INTO node_config (key, value) VALUES ('block_notices', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(marks));
}

/** What the notice says: who, how many, and the one thing to open. */
export function blockNoticeBody(name: string, n: number): string {
    return trn(n,
        "{n} member has blocked {name} in the last 30 days. Open {name}'s profile to see their posts. Any reports about them are in the Reports queue.",
        "{n} members have blocked {name} in the last 30 days. Open {name}'s profile to see their posts. Any reports about them are in the Reports queue.",
        { name });
}

export interface BlockNoticeCallbacks {
    deliverPushNotices: (targets: string[], actor: string, title: string, body: string, data: Record<string, any>, category: 'marketplace', kind: PushNoticeKind,
        rehearsal?: boolean, options?: { bellOnly?: boolean }) => { sent: number; told: number };
}

/**
 * The hourly look (the header): tells the owners and admins of each person {@link BLOCK_NOTICE_AT} members have blocked in
 * the last 30 days, once in 30 days each. Returns how many people it told them about. The main server only.
 */
export function tellOwnersOfBlocks(cb: BlockNoticeCallbacks, now: number = Date.now()): number {
    if (getNodeRole() === 'backup') return 0;
    return db.transaction(() => {
        const kept = readMarks();
        const marks = Object.fromEntries(Object.entries(kept).filter(([, at]) => now - Date.parse(at) < WINDOW_MS));
        let changed = Object.keys(marks).length !== Object.keys(kept).length;
        let left = BLOCK_NOTICES_A_DAY - Object.values(marks).filter(at => now - Date.parse(at) < DAY_MS).length;
        const people = left <= 0 ? [] : (db.prepare(`SELECT b.blocked_pubkey AS pk, m.callsign AS name, COUNT(*) AS n
            FROM member_blocks b JOIN members who ON who.public_key = b.owner_pubkey JOIN members m ON m.public_key = b.blocked_pubkey
            WHERE b.created_at > ? AND ${ACTIVE('who')} AND ${ACTIVE('m')} AND m.is_treasury = 0
            GROUP BY b.blocked_pubkey HAVING COUNT(*) >= ${BLOCK_NOTICE_AT}
            ORDER BY n DESC, MIN(b.created_at), pk`).all(new Date(now - WINDOW_MS).toISOString()) as { pk: string; name: string; n: number }[])
            .filter(p => !marks[p.pk]);
        const helpers = people.length === 0 ? [] : db.prepare(`SELECT nr.member_pubkey FROM node_roles nr JOIN members m ON m.public_key = nr.member_pubkey
            WHERE nr.role IN ('owner', 'admin') AND ${NODE_ROLE_ACTS}`).pluck().all() as string[];
        let told = 0;
        for (const p of people) {
            if (left <= 0) break;
            const to = helpers.filter(h => h !== p.pk);
            if (to.length === 0) continue;
            const sent = cb.deliverPushNotices(to, 'SYSTEM', tr(TITLE), blockNoticeBody(p.name, p.n), { screen: 'profile', publicKey: p.pk },
                'marketplace', 'owner.blocks', false, { bellOnly: true });
            if (sent.told === 0) continue;
            marks[p.pk] = new Date(now).toISOString();
            changed = true;
            left--;
            told++;
        }
        if (changed) writeMarks(marks);
        return told;
    })();
}

/** A re-key (engine/member-wizards.ts completeRekey, in its transaction, beside moveBlocks): the mark is the person's. */
export function moveBlockNotice(oldKey: string, newKey: string): void {
    const marks = readMarks();
    const was = marks[oldKey];
    if (!was) return;
    delete marks[oldKey];
    if (!marks[newKey] || marks[newKey] < was) marks[newKey] = was;
    writeMarks(marks);
}

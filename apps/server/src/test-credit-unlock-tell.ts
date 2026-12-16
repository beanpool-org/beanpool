/**
 * Test Suite: the node tells (credit-unlock slice FO1; engine/credit-unlock-tell.ts; DESIGN-credit-unlock-offer-fable.md
 * §2.4, §2.8, §2.11). DECIDED (Marty, 4 Dec 2026, "go"; 5 Dec 2026, "yes to all credit unlock picks, go", D2, D3, D6).
 * Over HTTPS, through the real middleware:
 *
 *   1. a vouch from a profile tells the member, by name: "{name} gave you {n} Beans of credit", then the ask; once an
 *      Offer of theirs counts, "They're yours to use." (before this a vouch told nobody)
 *   2. Home's `me.gift`: waiting (the amount, who gave it, when the latest piece came); the Post that opens it answers
 *      `giftOpened`, and Home says `opened` with when; a second Offer opens nothing and tells nobody
 *   3. the giver's notice (D3): one kept notice and one bell row, kind `first_offer`, `screen: 'post'`, the Offer's title, no
 *      Beans; only givers in the group for a group's Offer; the inviter when only the community gave; never a suspended
 *      giver; never a giver who blocked the member or whom the member blocked, the inviter's fallback the same; a
 *      re-opening after a person's removal (D6) is thanked again and tells no giver, and Home said `again` first
 *   4. a keeper's Offer for their enterprise opens their own gift (D2): `giftOpened` in the enterprise route's answer
 *   5. an Offer for one named person opens nothing; a frozen line has no `me.gift`; the thank-you leaves Home after 7 days
 *   6. a long name is cut with "…" so the title stays inside the kept notices' 80 characters, and the notice is kept
 *   7. carried from #3424: the top-up at the end of an hourly deal answers GIFT_WAITING with `code` and `gift` to its payer;
 *      an enterprise's yes to a buyer who can no longer pay answers `payer_cant_pay`, never the buyer's reason or gift
 *   8. the asking and approving doors over HTTP (escrow.ts requestPost, approvePostRequest): asking for an Offer, and a Need's
 *      author saying yes to a helper, answer GIFT_WAITING with `code` and `gift` to the payer; a helper asking on that Need
 *      reads `payer_cant_pay` and no gift. A gift from five people: the refusal's `gift` and Home's `me.gift` both name the
 *      same three, both count five, and the sentence says "and 4 others"
 *
 * Run: SERVER_SUITES_ONLY=test-credit-unlock-tell TEST_ALL_JOBS=2 node scripts/run-server-suites.mjs
 */
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
delete process.env.CF_RECORD_NAME;
delete process.env.ENFORCE_READ_AUTH;
delete process.env.ENFORCE_WS_AUTH;
delete process.env.NODE_PROFILE;

import crypto from 'node:crypto';
import { initTls } from './services/tls.js';
import { TEST_PHOTO } from './post-test-helper.js';
import { initStateEngine, seedGenesisMember, transfer, acceptPost, requestPost, getBalance } from './state-engine.js';
import { startHttpsServer, resetAdminRateLimit } from './https-server.js';
import { grantNodeRole } from './engine/node-roles.js';
import { resetGatewayRateLimit } from './gateway-rate-limit.js';
import { resetAdminAuthTarpit } from './admin-auth.js';
import { pruneAuthAttempts } from './auth-rate-limit.js';
import { db } from './db/db.js';
import { setMemberPhoto } from '@beanpool/engine';
import { signRequest, SIGNED_FOR_HEADER, signedForHost } from './signed-request-test-helper.js';
import { gaveYouTitle, firstOfferTitle, firstOfferBody } from './engine/credit-unlock-tell.js';
import { NOTICE_LIMITS } from './engine/kept-notices.js';

let run = 0, passed = 0;
function assert(cond: boolean, msg: string): void {
    run++;
    if (cond) { passed++; console.log(`✓ ${msg}`); } else console.error(`✗ ${msg}`);
}

interface Id { pk: string; priv: crypto.KeyObject; name: string }
interface Res { status: number; body: any }
let BASE = '';
const hc = (beans: number) => Math.round(beans * 100);
const DAY = 86_400_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const show = (v: unknown) => JSON.stringify(v)?.slice(0, 220);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ASK = "What's one thing you could offer your community? Share one, and they're yours to use.";
const YOURS = "They're yours to use.";

function keypair(name: string): Id {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    return { pk: publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex'), priv: privateKey, name };
}

function makeMember(name: string, extra: { invitedBy?: string; treasury?: boolean } = {}): Id {
    const id = keypair(name);
    db.prepare(`INSERT INTO members (public_key, callsign, joined_at, invited_by, invite_code, status, is_treasury)
                VALUES (?, ?, ?, ?, 'TEST', 'active', ?)`).run(id.pk, name, ago(30 * DAY), extra.invitedBy ?? 'genesis', extra.treasury ? 1 : 0);
    setMemberPhoto(db, id.pk, 'data:image/png;base64,iVBORw0KGgo=');
    db.prepare('INSERT OR IGNORE INTO accounts (public_key, balance_c, last_demurrage_epoch) VALUES (?, 0, 0)').run(id.pk);
    return id;
}

/** A gift of credit line from `from` to `to`, as a vouch lands it (engine/vouchers.ts addVouchRow). */
function gift(from: Id, to: Id, beans: number): void {
    db.prepare(`INSERT INTO room_gifts (id, from_pubkey, to_pubkey, root_pubkey, kind, amount_c) VALUES (?, ?, ?, ?, 'vouch', ?)`)
        .run(crypto.randomUUID(), from.pk, to.pk, from.pk, hc(beans));
}

async function call(method: string, id: Id, path: string, body?: unknown): Promise<Res> {
    resetGatewayRateLimit();
    resetAdminRateLimit();
    resetAdminAuthTarpit();
    pruneAuthAttempts(Date.now() + 120_000);
    const bodyString = body === undefined ? '' : JSON.stringify(body);
    const ts = Date.now();
    const nonce = crypto.randomBytes(16).toString('hex');
    const headers: Record<string, string> = {
        'X-Public-Key': id.pk,
        'X-Signature': signRequest(id.priv, { method, path: path.split('?')[0], timestamp: ts, nonce, body: bodyString }),
        [SIGNED_FOR_HEADER]: signedForHost(),
        'X-Timestamp': String(ts),
        'X-Nonce': nonce,
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${BASE}${path}`, { method, headers, body: body !== undefined ? bodyString : undefined });
    let json: any; try { json = await res.json(); } catch { /* empty */ }
    return { status: res.status, body: json };
}

interface Kept { id: string; recipient: string; title: string; body: string; data: any }
const keptSince = (since: number): Kept[] => (db.prepare('SELECT id, recipient, title, body, data, rowid FROM moderation_notices WHERE rowid > ? ORDER BY rowid').all(since) as any[])
    .map((r) => ({ ...r, data: (() => { try { return JSON.parse(r.data); } catch { return {}; } })() }));
const bellSince = (since: number) => db.prepare('SELECT recipient, kind, title, body, data, rowid FROM push_notices WHERE rowid > ? ORDER BY rowid').all(since) as any[];
const maxRow = (table: string) => (db.prepare(`SELECT COALESCE(MAX(rowid), 0) AS n FROM ${table}`).get() as { n: number }).n;

/** The community's known floor for `who`, as an admin's confirmation gives it (nobody named on the card). */
function confirmed(who: Id, by: Id): void {
    db.prepare('INSERT INTO confirmations (id, member_pubkey, entry_id, confirmed_by, needs_second) VALUES (?, ?, ?, ?, 0)')
        .run(crypto.randomBytes(16).toString('hex'), who.pk, crypto.randomBytes(16).toString('hex'), by.pk);
}

async function main(): Promise<void> {
    console.log('The node tells (credit unlock FO1), over HTTPS\n');
    await initTls();
    initStateEngine();
    BASE = `https://localhost:${await startHttpsServer(0)}`;

    const founder = keypair('Founder');
    seedGenesisMember(founder.pk, founder.name);
    const olive = makeMember('Olive');
    grantNodeRole(olive.pk, 'owner', 'SYSTEM');
    const ana = makeMember('Ana');
    const home = async (who: Id) => (await call('GET', who, '/api/home?cards=beans')).body?.me;
    const offer = (who: Id, title: string, extra: Record<string, unknown> = {}) => call('POST', who, '/api/marketplace/posts', {
        type: 'offer', category: 'produce', title, description: 'Picked when you ask', price_c: hc(10), priceType: 'fixed',
        authorPublicKey: who.pk, lat: -28.7, lng: 153.5, photos: [TEST_PHOTO], ...extra,
    });

    // ── 1. A vouch from a profile tells the member ──
    console.log('── 1. a vouch tells the member ──');
    const bo = makeMember('Bo');
    let k0 = maxRow('moderation_notices'), b0 = maxRow('push_notices');
    const vouch = await call('POST', olive, '/api/vouch', { memberPubkey: bo.pk, vouchAmount: hc(50) });
    await sleep(80);
    let kept = keptSince(k0), bell = bellSince(b0);
    assert(vouch.status === 200, `Olive vouches 50 for Bo (${vouch.status} ${show(vouch.body)})`);
    assert(kept.length === 1 && kept[0].recipient === bo.pk && kept[0].title === 'Olive gave you 50 Beans of credit' && kept[0].body === ASK
        && kept[0].data.kind === 'credit_vouch' && kept[0].data.amount === hc(50),
        `Bo's kept notice: "Olive gave you 50 Beans of credit", then the ask (${show(kept.map((k) => [k.recipient === bo.pk, k.title, k.body, k.data]))})`);
    assert(bell.length === 1 && bell[0].recipient === bo.pk && bell[0].kind === 'community.notice' && bell[0].body === ASK,
        `and one bell row, Bo's, a community notice (${show(bell.map((r) => [r.recipient === bo.pk, r.kind, r.title]))})`);
    assert(!JSON.stringify(kept[0]?.data ?? {}).includes('balance'), 'never a balance in it');

    // ── 2. Home's me.gift, and the Post that opens it ──
    console.log('── 2. me.gift and giftOpened ──');
    const waiting = (await home(bo))?.gift;
    assert(waiting?.state === 'waiting' && waiting.amount_c === hc(50) && waiting.from?.length === 1 && waiting.from[0].pubkey === olive.pk
        && waiting.from[0].name === 'Olive' && waiting.people === 1 && waiting.community === false && waiting.again === false && waiting.openedAt === null
        && typeof waiting.latestAt === 'string' && waiting.latestAt === new Date(Date.parse(waiting.latestAt)).toISOString(),
        `Bo's Home: the gift waits, 50 Beans from Olive, when it came (${show(waiting)})`);
    const noGiftHome = await home(ana);
    assert(noGiftHome && !('gift' in noGiftHome), `a member with no gift has no me.gift (${show(noGiftHome && Object.keys(noGiftHome))})`);

    k0 = maxRow('moderation_notices'); b0 = maxRow('push_notices');
    const first = await offer(bo, "Bo's lemons");
    await sleep(80);
    kept = keptSince(k0); bell = bellSince(b0);
    assert(first.status === 200 && first.body?.giftOpened?.amount_c === hc(50) && first.body.giftOpened.from?.[0]?.pubkey === olive.pk
        && first.body.giftOpened.people === 1 && first.body.giftOpened.community === false,
        `Bo's first Offer answers giftOpened: 50 Beans from Olive (${first.status} ${show(first.body?.giftOpened)})`);
    const postId = first.body?.post?.id;
    assert(kept.length === 1 && kept[0].recipient === olive.pk && kept[0].title === 'Bo just shared their first offer'
        && kept[0].body === '“Bo\'s lemons”. Take a look.' && kept[0].data.kind === 'first_offer' && kept[0].data.screen === 'post' && kept[0].data.postId === postId,
        `Olive hears: "Bo just shared their first offer", the Offer's title, a tap opens it (${show(kept.map((k) => [k.recipient === olive.pk, k.title, k.body, k.data]))})`);
    assert(bell.length === 1 && bell[0].recipient === olive.pk && bell[0].kind === 'community.notice' && JSON.parse(bell[0].data ?? '{}').noticeId === kept[0]?.id,
        `and one push, Olive's, naming the kept copy (${show(bell.map((r) => [r.recipient === olive.pk, r.kind, r.data]))})`);
    assert(!/\d/.test(kept[0]?.title ?? '') && !/Beans/.test(kept[0]?.body ?? ''), 'no Beans and no figure in the giver\'s notice');
    const opened = (await home(bo))?.gift;
    const createdAt = (db.prepare('SELECT created_at FROM posts WHERE id = ?').get(postId) as { created_at: string }).created_at;
    assert(opened?.state === 'opened' && opened.openedAt === new Date(Date.parse(createdAt)).toISOString() && opened.amount_c === hc(50) && opened.again === false,
        `Bo's Home: opened, keyed on when the Offer was posted (${show(opened)})`);

    k0 = maxRow('moderation_notices');
    const second = await offer(bo, "Bo's limes");
    assert(second.status === 200 && !('giftOpened' in (second.body ?? {})) && keptSince(k0).length === 0,
        `a second Offer opens nothing and tells nobody (${second.status} ${show(second.body?.giftOpened)} ${keptSince(k0).length})`);

    // A vouch for someone whose Offer already counts: "They're yours to use."
    k0 = maxRow('moderation_notices');
    const again = await call('POST', olive, '/api/vouch', { memberPubkey: bo.pk, raiseTo: hc(100) });
    kept = keptSince(k0);
    assert(again.status === 200 && kept.length === 1 && kept[0].title === 'Olive gave you 50 Beans of credit' && kept[0].body === YOURS,
        `a raise once Bo's Offer counts: what it added, then "They're yours to use." (${again.status} ${show(kept.map((k) => [k.title, k.body]))})`);

    // ── 3. Who hears ──
    console.log('── 3. who hears ──');
    // A group's Offer: only givers in that group.
    const cy = makeMember('Cy');
    gift(ana, cy, 75);
    gift(olive, cy, 25);
    const groupId = crypto.randomUUID();
    db.prepare(`INSERT INTO groups (id, name, slug, created_by) VALUES (?, 'Lemon group', ?, ?)`).run(groupId, `lemon-${groupId.slice(0, 8)}`, cy.pk);
    db.prepare(`INSERT INTO group_members (group_id, member_pubkey, role, status) VALUES (?, ?, 'convenor', 'active')`).run(groupId, cy.pk);
    db.prepare(`INSERT INTO group_members (group_id, member_pubkey, role, status) VALUES (?, ?, 'member', 'active')`).run(groupId, ana.pk);
    k0 = maxRow('moderation_notices');
    const groupOffer = await offer(cy, "Cy's group lemons", { audienceScope: 'group', targetGroupId: groupId });
    kept = keptSince(k0);
    assert(groupOffer.status === 200 && groupOffer.body?.giftOpened?.people === 2 && groupOffer.body.giftOpened.from?.[0]?.pubkey === ana.pk,
        `a group's Offer opens Cy's gift, the biggest giver first (${groupOffer.status} ${show(groupOffer.body?.giftOpened ?? groupOffer.body)})`);
    assert(kept.length === 1 && kept[0].recipient === ana.pk,
        `only Ana, who is in the group, hears; Olive, who is not, does not (${show(kept.map((k) => k.recipient === ana.pk ? 'Ana' : k.recipient === olive.pk ? 'Olive' : 'other'))})`);

    // Only the community gave (an admin's confirmation): whoever invited them hears.
    const dee = makeMember('Dee', { invitedBy: ana.pk });
    confirmed(dee, olive);
    const deeWaits = (await home(dee))?.gift;
    assert(deeWaits?.state === 'waiting' && deeWaits.community === true && deeWaits.from?.length === 0 && deeWaits.people === 0 && deeWaits.amount_c > 0,
        `Dee's Home: the community's gift waits, nobody named (${show(deeWaits)})`);
    k0 = maxRow('moderation_notices');
    const deeOffer = await offer(dee, "Dee's bread");
    kept = keptSince(k0);
    assert(deeOffer.body?.giftOpened?.community === true && kept.length === 1 && kept[0].recipient === ana.pk && kept[0].title === 'Dee just shared their first offer',
        `only the community gave: Ana, who invited Dee, hears (${show(deeOffer.body?.giftOpened)} ${show(kept.map((k) => [k.recipient === ana.pk, k.title]))})`);

    // Never a suspended giver.
    const gus = makeMember('Gus');
    const hal = makeMember('Hal');
    const ivy = makeMember('Ivy');
    gift(hal, gus, 60);
    gift(ivy, gus, 20);
    db.prepare("UPDATE members SET status = 'suspended' WHERE public_key = ?").run(hal.pk);
    k0 = maxRow('moderation_notices');
    const gusOffer = await offer(gus, "Gus's eggs");
    kept = keptSince(k0);
    assert(gusOffer.status === 200 && kept.length === 1 && kept[0].recipient === ivy.pk,
        `a suspended giver is not told; the other giver is (${gusOffer.status} ${show(kept.map((k) => k.recipient === hal.pk ? 'Hal' : k.recipient === ivy.pk ? 'Ivy' : 'other'))})`);

    // Never a giver who blocked the member, nor one the member blocked (engine/member-blocks.ts header; asked-push.ts both ways).
    const block = async (owner: Id, target: Id) => {
        const r = await call('POST', owner, '/api/blocks', { targetPubkey: target.pk });
        assert(r.status === 200 && r.body?.success === true, `setup: ${owner.name} blocks ${target.name} (${r.status} ${show(r.body?.error ?? r.body?.added?.length)})`);
    };
    const nia = makeMember('Nia');
    const tam = makeMember('Tam');
    const uli = makeMember('Uli');
    const vic = makeMember('Vic');
    gift(tam, nia, 50);
    gift(uli, nia, 30);
    gift(vic, nia, 20);
    await block(tam, nia);
    await block(nia, uli);
    const who = (pk: string) => pk === tam.pk ? 'Tam' : pk === uli.pk ? 'Uli' : pk === vic.pk ? 'Vic' : 'other';
    k0 = maxRow('moderation_notices'); b0 = maxRow('push_notices');
    const niaOffer = await offer(nia, "Nia's figs");
    await sleep(80);
    kept = keptSince(k0); bell = bellSince(b0);
    assert(niaOffer.status === 200 && niaOffer.body?.giftOpened?.people === 3 && kept.length === 1 && kept[0].recipient === vic.pk && kept[0].title === 'Nia just shared their first offer',
        `Tam blocked Nia and Nia blocked Uli: neither is told; Vic, who blocked nobody, is (${niaOffer.status} ${show(niaOffer.body?.giftOpened?.people)} ${show(kept.map((k) => who(k.recipient)))})`);
    assert(bell.length === 1 && bell[0].recipient === vic.pk && !bell.some((r) => r.recipient === tam.pk || r.recipient === uli.pk),
        `and no push reaches Tam or Uli; Vic's does (${show(bell.map((r) => who(r.recipient)))})`);

    // The inviter's fallback reads blocks the same way.
    const wyn = makeMember('Wyn');
    const xia = makeMember('Xia', { invitedBy: wyn.pk });
    confirmed(xia, olive);
    await block(wyn, xia);
    k0 = maxRow('moderation_notices'); b0 = maxRow('push_notices');
    const xiaOffer = await offer(xia, "Xia's honey");
    await sleep(80);
    assert(xiaOffer.status === 200 && xiaOffer.body?.giftOpened?.community === true && keptSince(k0).length === 0 && bellSince(b0).length === 0,
        `only the community gave Xia, and Wyn, who invited her, blocked her: Xia is thanked, Wyn hears nothing, no push (${xiaOffer.status} ${show(xiaOffer.body?.giftOpened)} ${keptSince(k0).length} ${bellSince(b0).length})`);
    const yan = makeMember('Yan');
    const zoe = makeMember('Zoe', { invitedBy: yan.pk });
    confirmed(zoe, olive);
    await block(zoe, yan);
    k0 = maxRow('moderation_notices'); b0 = maxRow('push_notices');
    const zoeOffer = await offer(zoe, "Zoe's seedlings");
    await sleep(80);
    assert(zoeOffer.status === 200 && zoeOffer.body?.giftOpened?.community === true && keptSince(k0).length === 0 && bellSince(b0).length === 0,
        `Zoe blocked Yan, who invited her: Yan hears nothing, no push (${zoeOffer.status} ${show(zoeOffer.body?.giftOpened)} ${keptSince(k0).length} ${bellSince(b0).length})`);

    // A re-opening after a person's removal (D6): Home says `again`, the new Offer is thanked, no giver hears twice.
    const eli = makeMember('Eli');
    gift(olive, eli, 40);
    const eliFirst = await offer(eli, "Eli's jam");
    db.prepare("UPDATE posts SET active = 0, removed_by_moderator_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(eliFirst.body?.post?.id);
    const eliAgain = (await home(eli))?.gift;
    assert(eliAgain?.state === 'waiting' && eliAgain.again === true, `after a person removed Eli's only Offer, the gift waits again, said so (${show(eliAgain)})`);
    k0 = maxRow('moderation_notices');
    const eliSecond = await offer(eli, "Eli's marmalade");
    assert(eliSecond.body?.giftOpened?.amount_c === hc(40) && keptSince(k0).length === 0,
        `a new Offer opens it again and is thanked (giftOpened), and no giver hears a second time (${show(eliSecond.body?.giftOpened)} ${keptSince(k0).length})`);

    // ── 4. A keeper's Offer for their enterprise (D2) ──
    console.log('── 4. a keeper (D2) ──');
    const fay = makeMember('Fay');
    gift(olive, fay, 30);
    const mill = makeMember('Mill', { treasury: true });
    db.prepare('INSERT INTO treasury_operators (treasury_pubkey, member_pubkey) VALUES (?, ?)').run(mill.pk, fay.pk);
    db.prepare('UPDATE members SET can_operate = 1 WHERE public_key = ?').run(fay.pk);
    k0 = maxRow('moderation_notices');
    const millOffer = await call('POST', fay, `/api/treasury/${mill.pk}/offer`, {
        category: 'produce', title: 'Flour from the mill', description: 'Stone ground', price_c: hc(40), priceType: 'fixed', lat: -28.7, lng: 153.5, photos: [TEST_PHOTO],
    });
    kept = keptSince(k0);
    assert(millOffer.status === 200 && millOffer.body?.giftOpened?.amount_c === hc(30) && kept.length === 1 && kept[0].recipient === olive.pk && kept[0].title === 'Fay just shared their first offer',
        `Fay's Offer for the Mill opens her own gift (giftOpened) and Olive hears (${millOffer.status} ${show(millOffer.body?.giftOpened ?? millOffer.body)} ${show(kept.map((k) => k.title))})`);

    // ── 5. What opens nothing; what Home leaves out ──
    console.log('── 5. what opens nothing ──');
    const jo = makeMember('Jo');
    gift(olive, jo, 100);
    k0 = maxRow('moderation_notices');
    const direct = await offer(jo, 'Only for Ana', { audienceScope: 'direct', targetPubkey: ana.pk });
    assert(!('giftOpened' in (direct.body ?? {})) && keptSince(k0).length === 0 && (await home(jo))?.gift?.state === 'waiting',
        `an Offer for one named person opens nothing, tells nobody, and the gift still waits (${direct.status} ${show(direct.body?.error ?? direct.body?.giftOpened)})`);
    const kit = makeMember('Kit');
    gift(olive, kit, 50);
    db.prepare('UPDATE members SET credit_frozen = 1 WHERE public_key = ?').run(kit.pk);
    const frozenHome = await home(kit);
    assert(frozenHome && !('gift' in frozenHome), `a line an admin froze has no me.gift (${show(frozenHome?.gift)})`);
    db.prepare("UPDATE posts SET created_at = ? WHERE id = ?").run(ago(8 * DAY), postId);
    db.prepare("UPDATE posts SET created_at = ? WHERE author_pubkey = ? AND id != ?").run(ago(8 * DAY), bo.pk, postId);
    const later = await home(bo);
    assert(later && !('gift' in later), `the thank-you leaves Home after 7 days (${show(later?.gift)})`);

    // ── 6. A long name stays inside the kept title ──
    console.log('── 6. long names ──');
    const longName = 'Wilhelmina Annabel Constance Fotheringham-Smythe of the Riverside Orchards';
    const t1 = gaveYouTitle(longName, hc(1000));
    const t2 = firstOfferTitle(longName);
    assert(t1.length <= NOTICE_LIMITS.title && t1.endsWith('… gave you 1,000 Beans of credit') && t1.startsWith('Wilhelmina'), `the gave-you title cuts the name with "…" to fit 80 (${t1.length}: ${t1})`);
    assert(t2.length <= NOTICE_LIMITS.title && t2.endsWith('… just shared their first offer'), `the first-offer title too (${t2.length}: ${t2})`);
    assert(gaveYouTitle('Ana', hc(25)) === 'Ana gave you 25 Beans of credit', 'a short name is never cut');
    const longTitle = 'L'.repeat(200);
    const body = firstOfferBody(longTitle);
    assert(body === `“${'L'.repeat(119)}…”. Take a look.`, `the Offer's title is cut at 120 characters (${body.length})`);
    const lou = makeMember('Lou');
    k0 = maxRow('moderation_notices');
    const longVouch = await call('POST', olive, '/api/vouch', { memberPubkey: lou.pk, vouchAmount: hc(25) });
    assert(longVouch.status === 200 && keptSince(k0).length === 1, `setup: a vouch with an ordinary name is kept (${longVouch.status})`);
    db.prepare('UPDATE members SET callsign = ? WHERE public_key = ?').run(longName, olive.pk);
    const mae = makeMember('Mae');
    k0 = maxRow('moderation_notices');
    const longVouch2 = await call('POST', olive, '/api/vouch', { memberPubkey: mae.pk, vouchAmount: hc(25) });
    kept = keptSince(k0);
    assert(longVouch2.status === 200 && kept.length === 1 && kept[0].title.length <= NOTICE_LIMITS.title && kept[0].title.endsWith('… gave you 25 Beans of credit'),
        `a voucher with a long name: the notice is kept, its name cut (${longVouch2.status} ${show(kept.map((k) => k.title))})`);
    db.prepare("UPDATE members SET callsign = 'Olive' WHERE public_key = ?").run(olive.pk);

    // ── 7. Carried from #3424: the credit rule's code at two more spending doors ──
    console.log('── 7. the top-up and an enterprise\'s yes ──');
    const ned = makeMember('Ned');
    gift(olive, ned, 100);
    transfer('genesis', ned.pk, hc(10), 'seed Ned', 'direct', true);
    const sam = makeMember('Sam');
    const samOffer = await offer(sam, 'An hour in the garden', { price_c: hc(10), priceType: 'hourly', repeatable: true });
    const deal = acceptPost(samOffer.body?.post?.id, ned.pk, 1) as any;
    assert(!!deal?.id, `setup: Ned takes an hour of Sam's garden help on the Beans he holds (${show(deal?.id)})`);
    const before = getBalance(ned.pk).balance_c;
    const topUp = await call('POST', ned, '/api/marketplace/transactions/complete', { transactionId: deal?.id, confirmerPublicKey: ned.pk, finalHours: 2 });
    assert(topUp.status === 400 && /^GIFT_WAITING: Your 100 Beans from Olive are waiting\./.test(String(topUp.body?.error)) && topUp.body?.code === 'GIFT_WAITING'
        && topUp.body?.gift?.held_c === hc(100) && topUp.body.gift.open === false,
        `the top-up that needs the waiting gift: GIFT_WAITING, with code and gift beside it, to the payer (${topUp.status} ${show(topUp.body)})`);
    assert(getBalance(ned.pk).balance_c === before, 'and no Bean moved');

    const pip = makeMember('Pip');
    const quay = makeMember('Quay', { treasury: true });
    db.prepare('INSERT INTO treasury_operators (treasury_pubkey, member_pubkey) VALUES (?, ?)').run(quay.pk, pip.pk);
    db.prepare('UPDATE members SET can_operate = 1 WHERE public_key = ?').run(pip.pk);
    const quayOffer = await call('POST', pip, `/api/treasury/${quay.pk}/offer`, {
        category: 'produce', title: 'Oysters', description: 'From the quay', price_c: hc(40), priceType: 'fixed', lat: -28.7, lng: 153.5, photos: [TEST_PHOTO],
    });
    const rue = makeMember('Rue');
    gift(olive, rue, 100);
    transfer('genesis', rue.pk, hc(50), 'seed Rue', 'direct', true);
    const asked = requestPost(quayOffer.body?.post?.id, rue.pk) as any;
    assert(!!asked?.id, `setup: Rue asks for the Quay's oysters on the Beans she holds (${show(asked?.id ?? quayOffer.body)})`);
    // Before the Quay answers, Rue spends the Beans she holds on Sam's lemons (an escrow hold): only her waiting gift is left.
    const lemons = await offer(sam, 'A box of lemons', { price_c: hc(50), priceType: 'fixed' });
    const spent = acceptPost(lemons.body?.post?.id, rue.pk) as any;
    assert(!!spent?.id && getBalance(rue.pk).balance_c === 0, `setup: Rue spends the Beans she holds on Sam's lemons (${show(spent?.id)} ${getBalance(rue.pk).balance_c})`);
    const yes = await call('POST', pip, `/api/treasury/${quay.pk}/approve`, { transactionId: asked?.id });
    assert(yes.status === 400 && yes.body?.error === "Rue can't pay for this just now." && yes.body?.code === 'payer_cant_pay' && !('gift' in (yes.body ?? {})),
        `the Quay says yes to a buyer who can no longer pay: payer_cant_pay, never her reason or her gift (${yes.status} ${show(yes.body)})`);

    // ── 8. The asking and approving doors over HTTP; a gift from five people ──
    console.log('── 8. asking, approving, and five givers ──');
    // Asking for an Offer (escrow.ts requestPost, the asker pays): a gift from five people, nothing held.
    const uma = makeMember('Uma');
    const fivers = ['Abe', 'Bix', 'Cob', 'Dru', 'Eve'].map((n) => makeMember(n));
    fivers.forEach((g, i) => gift(g, uma, 30 - i * 5)); // 30, 25, 20, 15, 10: 100 Beans, Abe's the biggest
    const honey = await offer(sam, 'A jar of honey', { price_c: hc(40), priceType: 'fixed', repeatable: true });
    const ask = await call('POST', uma, '/api/marketplace/posts/request', { postId: honey.body?.post?.id, buyerPublicKey: uma.pk });
    assert(ask.status === 400 && ask.body?.code === 'GIFT_WAITING' && ask.body?.gift?.held_c === hc(100) && ask.body.gift.open === false
        && /^GIFT_WAITING: Your 100 Beans from Abe and 4 others are waiting\. /.test(String(ask.body?.error)),
        `asking for an Offer on a waiting gift: GIFT_WAITING, with code and gift beside the sentence, to the asker who pays (${ask.status} ${show(ask.body)})`);
    const umaHome = (await home(uma))?.gift;
    const names = (from: any) => Array.isArray(from) ? from.map((g: any) => g.name).join(',') : String(from);
    assert(ask.body?.gift?.from?.length === 3 && names(ask.body.gift.from) === 'Abe,Bix,Cob' && ask.body.gift.people === 5
        && umaHome?.from?.length === 3 && names(umaHome.from) === names(ask.body.gift.from) && umaHome.people === ask.body.gift.people,
        `five givers: the refusal's gift and Home's me.gift name the same three (biggest first) and both count five; the sentence's "4 others" is that count less one (${show(ask.body?.gift)} ${show(umaHome)})`);

    // A Need's author saying yes to a helper (escrow.ts approvePostRequest, the author pays).
    const ada = makeMember('Ada');
    gift(olive, ada, 100);
    transfer('genesis', ada.pk, hc(50), 'seed Ada', 'direct', true);
    const need = await offer(ada, 'Help moving a couch', { type: 'need', price_c: hc(40), priceType: 'fixed' });
    const needId = need.body?.post?.id;
    assert(need.status === 200 && !!needId, `setup: Ada posts a Need the Beans she holds cover (${need.status} ${show(need.body?.error ?? needId)})`);
    const cal = makeMember('Cal');
    const helpAsk = await call('POST', cal, '/api/marketplace/posts/request', { postId: needId, buyerPublicKey: cal.pk });
    assert(helpAsk.status === 200 && !!helpAsk.body?.transaction?.id, `setup: Cal asks to help while Ada can pay (${helpAsk.status} ${show(helpAsk.body?.error ?? helpAsk.body?.transaction?.id)})`);
    const figs = await offer(sam, 'A box of figs', { price_c: hc(50), priceType: 'fixed', repeatable: true });
    const adaSpent = acceptPost(figs.body?.post?.id, ada.pk) as any;
    assert(!!adaSpent?.id && getBalance(ada.pk).balance_c === 0, `setup: Ada spends the Beans she holds on Sam's figs (${show(adaSpent?.id)} ${getBalance(ada.pk).balance_c})`);
    const approve = await call('POST', ada, '/api/marketplace/transactions/approve', { transactionId: helpAsk.body?.transaction?.id, authorPublicKey: ada.pk });
    assert(approve.status === 400 && approve.body?.code === 'GIFT_WAITING' && approve.body?.gift?.held_c === hc(100) && approve.body.gift.from?.[0]?.name === 'Olive'
        && approve.body.gift.people === 1 && /^GIFT_WAITING: Your 100 Beans from Olive are waiting\./.test(String(approve.body?.error)),
        `Ada says yes to Cal on her waiting gift: GIFT_WAITING, with code and gift beside the sentence, to her, the payer (${approve.status} ${show(approve.body)})`);
    assert(getBalance(ada.pk).balance_c === 0, 'and no Bean moved');
    const dex = makeMember('Dex');
    const helpAsk2 = await call('POST', dex, '/api/marketplace/posts/request', { postId: needId, buyerPublicKey: dex.pk });
    assert(helpAsk2.status === 400 && helpAsk2.body?.error === "Ada can't pay for this just now." && helpAsk2.body?.code === 'payer_cant_pay' && !('gift' in (helpAsk2.body ?? {})),
        `a helper asking on that Need now: payer_cant_pay, never Ada's reason or her gift (${helpAsk2.status} ${show(helpAsk2.body)})`);

    console.log(`\n${passed}/${run} passed`);
    process.exit(passed === run ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });

/**
 * Every notice and chat line a deal writes, in the money words (DESIGN-money-words-2612-fable.md §2.1, slice MW3b): Beans are
 * held in trust, released, or sent back. Never escrow, credits, funds, a refund or a provider.
 *
 * A notice's title and body, and the English copy stored beside a deal's chat line, are written once in English and kept, so
 * the words tool's table test (scripts/words/money-words.test.mjs) never sees them. This suite holds them instead: it walks a
 * deal through each way it can go, over real HTTPS through the signature middleware with Expo stubbed (nothing leaves this
 * machine), and reads what each person is told where they read it, their bell (GET /api/notices/push), beside the chat line.
 *
 *   1. The table: each step of a deal, who is told, the exact title and body, and the exact chat line, for a deal in Beans and
 *      again for a free one, of which no line may say Beans are held, paid or sent back (engine/deal-notice-words.ts).
 *   2. The ledger's memos for those same deals are not reworded: they are records, which readers of old rows know.
 *   3. The deal push no route calls today (state-engine.ts sendPushNotification), kind by kind.
 *   4. Delete account with a deal under way, or with only a request waiting: refused in those words, and in the reader's
 *      language (it goes through the words layer, member-words.ts).
 *   5. The sentence of a community with deals switched off.
 *   6. The sweep: no notice or chat line this suite made the server keep has a retired word. A new step belongs in the table.
 */
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
for (const k of ['CF_RECORD_NAME', 'NODE_ROLE', 'NODE_PROFILE', 'EXPO_ACCESS_TOKEN', 'ENFORCE_READ_AUTH']) delete process.env[k];

import crypto from 'node:crypto';
import { setMemberPhoto } from '@beanpool/engine';
import { signRequest, SIGNED_FOR_HEADER, signedForHost } from './signed-request-test-helper.js';

let run = 0, passed = 0;
function assert(cond: boolean, msg: string): void {
    run++;
    if (cond) { passed++; console.log(`✓ ${msg}`); } else console.error(`✗ ${msg}`);
}
const flush = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r)); await new Promise(r => setTimeout(r, 20)); };
const DAY = 86400_000;
/** The story's figures are Beans; the node's are whole hundredths. */
const hc = (beans: number) => Math.round(beans * 100);

/** The words the design retires (§2.1's "Never" column) that a deal's sentence could still say. */
const RETIRED = /escrow|\bcredits?\b|\bfunds?\b|refund|\bprovider\b|trust hold|trust wallet|\blocked\b/i;
/** And what is retired as written: Beans in lower case, the bean picture, the old sign. */
const RETIRED_AS_WRITTEN = /\bbeans\b|\u{1FAD8}|Ʀ/u;

interface Id { pk: string; priv: crypto.KeyObject; name: string }
function newId(name: string): Id {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    return { pk: (publicKey.export({ type: 'spki', format: 'der' }) as Buffer).subarray(-32).toString('hex'), priv: privateKey, name };
}
let BASE = '';
let beforeCall: () => void = () => {};
async function call(method: 'GET' | 'POST', id: Id, route: string, body?: unknown, lang?: string): Promise<{ status: number; body: any }> {
    beforeCall();
    const raw = method === 'GET' ? '' : JSON.stringify(body ?? {});
    const ts = Date.now(); const nonce = crypto.randomBytes(16).toString('hex');
    const headers: Record<string, string> = {
        'X-Public-Key': id.pk, 'X-Timestamp': String(ts), 'X-Nonce': nonce,
        'X-Signature': signRequest(id.priv, { method, path: route.split('?')[0], timestamp: ts, nonce, body: raw }),
        [SIGNED_FOR_HEADER]: signedForHost(),
    };
    if (method !== 'GET') headers['Content-Type'] = 'application/json';
    if (lang) headers['X-Language'] = lang;
    const res = await fetch(`${BASE}${route}`, { method, headers, body: method === 'GET' ? undefined : raw });
    const text = await res.text(); let parsed: any = text; try { parsed = JSON.parse(text); } catch { /* */ }
    return { status: res.status, body: parsed };
}

async function main(): Promise<void> {
    console.log('Every notice and chat line of a deal, in the money words...\n');
    if (!process.env.BEANPOOL_DATA_DIR) throw new Error('BEANPOOL_DATA_DIR must be set to a fresh directory');
    const { initTls } = await import('./services/tls.js');
    const { wrapCreatePost } = await import('./post-test-helper.js');
    const se = await import('./state-engine.js');
    const createPost = wrapCreatePost(se.createPost);
    const { startHttpsServer } = await import('./https-server.js');
    const { db } = await import('./db/db.js');
    const { putPushTokenRow } = await import('./services/push-token-seal.js');
    const { resetGatewayRateLimit } = await import('./gateway-rate-limit.js');
    const { pruneAuthAttempts } = await import('./auth-rate-limit.js');
    const { featureOffMessage } = await import('./config/node-profile.js');
    const { SystemMessageType } = se;
    beforeCall = () => { resetGatewayRateLimit(); pruneAuthAttempts(Date.now() + 120_000); };
    await initTls();
    se.initStateEngine();
    BASE = `https://localhost:${await startHttpsServer(0)}`;

    const realFetch = globalThis.fetch;
    (globalThis as any).fetch = async (input: any, init?: any) => {
        const host = new URL(String(input instanceof Request ? input.url : input)).hostname;
        if (host === 'exp.host' || host.endsWith('expo.dev')) {
            const batch = JSON.parse(init?.body ?? '[]');
            return new Response(JSON.stringify({ data: batch.map(() => ({ status: 'ok', id: crypto.randomUUID() })) }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (host === 'localhost' || host === '127.0.0.1') return realFetch(input, init);
        throw new Error(`the test refused to contact ${host}`);
    };

    const olive = newId('Olive');
    se.seedGenesisMember(olive.pk, 'Olive');
    const member = (name: string, beans: number): Id => {
        const id = newId(name);
        db.prepare(`INSERT INTO members (public_key, callsign, joined_at, invited_by, invite_code, status) VALUES (?, ?, ?, ?, ?, 'active')`)
            .run(id.pk, name, new Date(Date.now() - 60 * DAY).toISOString(), olive.pk, `INV-${name.toUpperCase()}`);
        setMemberPhoto(db, id.pk, 'https://example.com/a.jpg');
        db.prepare('INSERT OR IGNORE INTO accounts (public_key, balance_c, last_demurrage_epoch) VALUES (?, 0, 0)').run(id.pk);
        if (!se.transfer('genesis', id.pk, hc(beans), 'Seed grant', 'direct', true)) throw new Error('seed grant failed');
        putPushTokenRow(id.pk, `ExponentPushToken[${name}-${crypto.randomBytes(8).toString('hex')}]`, 'android');
        return id;
    };
    const bea = member('Bea', 500), sid = member('Sid', 50);
    // Each has something on offer, so each may ask and accept.
    for (const m of [bea, sid]) createPost('offer', 'goods', `${m.name}'s seeds`, 'A packet', hc(1), 'fixed', m.pk, -28.55, 153.5, [], false);
    const offer = (title: string, beans: number): string => createPost('offer', 'goods', title, 'One of a kind', hc(beans), 'fixed', sid.pk, -28.55, 153.5, [], false)!.id;

    /** What this person's bell holds that it didn't at the last look, oldest first, as `title | body`. */
    const seen = new Set<string>();
    const told = async (who: Id): Promise<string[]> => {
        const res = await call('GET', who, '/api/notices/push');
        const fresh = (res.body?.notices ?? []).filter((n: any) => !seen.has(n.id)).reverse();
        for (const n of fresh) seen.add(n.id);
        return fresh.map((n: any) => `${n.title} | ${n.body}`);
    };
    /** The English copies stored in the pair's chat for one deal, oldest first. */
    const chatOf = (txId: string): string[] => (db.prepare("SELECT ciphertext, metadata FROM messages WHERE type = 'system' ORDER BY rowid").all() as any[])
        .filter(r => JSON.parse(r.metadata || '{}').transactionId === txId).map(r => r.ciphertext);
    const accept = async (postId: string): Promise<string> => {
        const res = await call('POST', bea, '/api/marketplace/posts/accept', { postId, buyerPublicKey: bea.pk });
        if (res.status !== 200) throw new Error(`accept refused: ${res.status} ${JSON.stringify(res.body)}`);
        return res.body.transaction.id;
    };
    const cancel = (who: Id, transactionId: string) => call('POST', who, '/api/marketplace/transactions/cancel', { transactionId, cancellerPublicKey: who.pk });

    try {
        // ── 1. The table ────────────────────────────────────────────────────────────────────────────────────────────
        console.log('--- 1. Each step of a deal: who is told, and the chat line ---');
        const HELD = '15 Beans held in trust.';
        const CANCELLED = 'Deal cancelled. Any Beans held in trust went back to the buyer.';
        const steps: { step: string; title: string; beans?: number; act: (txId: string) => unknown; bea: string[]; sid: string[]; chat: string[] }[] = [
            {
                step: 'an Offer accepted, then released', title: 'Firewood',
                act: txId => call('POST', bea, '/api/marketplace/transactions/complete', { transactionId: txId, confirmerPublicKey: bea.pk }),
                bea: [],
                sid: ['🛒 Offer Accepted | Bea accepted "Firewood". 15 Beans are held in trust.', '🎉 Deal Completed! | Payment of 14.78 Beans was released for "Firewood"'],
                chat: [HELD, 'Payment of 14.78 Beans released to the seller.'],
            },
            {
                step: 'cancelled by the buyer', title: 'Ladder', act: txId => cancel(bea, txId),
                bea: [],
                sid: ['🛒 Offer Accepted | Bea accepted "Ladder". 15 Beans are held in trust.', '🚫 Deal Cancelled | Deal for "Ladder" was cancelled. Any Beans held in trust went back to the buyer.'],
                chat: [HELD, CANCELLED],
            },
            {
                step: 'cancelled by the seller', title: 'Kettle', act: txId => cancel(sid, txId),
                bea: ['🚫 Deal Cancelled | Deal for "Kettle" was cancelled. Any Beans held in trust went back to the buyer.'],
                sid: ['🛒 Offer Accepted | Bea accepted "Kettle". 15 Beans are held in trust.'],
                chat: [HELD, CANCELLED],
            },
            {
                step: 'a dispute settled for the seller', title: 'Fence', act: txId => se.resolveEscrowDispute(txId, 'release_to_seller', 'owner:password'),
                bea: ['⚖️ Dispute Resolved | Dispute arbitrated by a community admin: Beans released to the seller for "Fence"'],
                sid: ['🛒 Offer Accepted | Bea accepted "Fence". 15 Beans are held in trust.', '⚖️ Dispute Resolved | Dispute arbitrated by a community admin: Beans released to the seller for "Fence"'],
                chat: [HELD, 'Dispute arbitrated by a community admin: Beans released to the seller.'],
            },
            {
                step: 'a dispute settled for the buyer, by a named admin, with a reason', title: 'Gate', act: txId => se.resolveEscrowDispute(txId, 'refund_to_buyer', olive.pk, { reason: 'It never came' }),
                bea: ['⚖️ Dispute Resolved | Dispute arbitrated by Olive: Beans sent back to the buyer for "Gate"'],
                sid: ['🛒 Offer Accepted | Bea accepted "Gate". 15 Beans are held in trust.', '⚖️ Dispute Resolved | Dispute arbitrated by Olive: Beans sent back to the buyer for "Gate"'],
                chat: [HELD, 'Dispute arbitrated by Olive: Beans sent back to the buyer — It never came.'],
            },
            {
                step: 'a dispute split', title: 'Shed', act: txId => se.resolveEscrowDispute(txId, 'split', 'owner:password'),
                bea: ['⚖️ Dispute Resolved | Dispute arbitrated by a community admin: Beans split 50/50 for "Shed"'],
                sid: ['🛒 Offer Accepted | Bea accepted "Shed". 15 Beans are held in trust.', '⚖️ Dispute Resolved | Dispute arbitrated by a community admin: Beans split 50/50 for "Shed"'],
                chat: [HELD, 'Dispute arbitrated by a community admin: Beans split 50/50.'],
            },
            {
                step: 'left open for 8 days: the buyer is nudged', title: 'Compost',
                act: txId => {
                    db.prepare("UPDATE marketplace_transactions SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-8 days') WHERE id = ?").run(txId);
                    se.runMarketplaceHygiene();
                },
                bea: ['⏳ Deal Awaiting Completion | "Compost" has been under way for over 7 days. Release the Beans to the seller, or cancel the deal.'],
                sid: ['🛒 Offer Accepted | Bea accepted "Compost". 15 Beans are held in trust.'],
                chat: [HELD],
            },
        ];
        // The same ways again for a deal that is free (sweep 23 Dec, row D): no Beans were held, so none is said to be held,
        // released or sent back, in the bell, the push or the chat's copy.
        const FREE = 'This one is free. No Beans move.';
        const FREE_CANCELLED = 'Deal cancelled. It was free, so no Beans moved.';
        const took = (title: string) => `🛒 Offer Accepted | Bea accepted "${title}". It is free, so no Beans move.`;
        const freeCancelled = (title: string) => `🚫 Deal Cancelled | Deal for "${title}" was cancelled. It was free, so no Beans moved.`;
        const freeRuled = (by: string, title: string, end: string) => `⚖️ Dispute Resolved | Dispute arbitrated by ${by}: the deal for "${title}" is ${end}. It was free, so no Beans moved.`;
        const freeSteps: typeof steps = [
            {
                step: 'accepted, then done', title: 'Old chairs',
                act: txId => call('POST', bea, '/api/marketplace/transactions/complete', { transactionId: txId, confirmerPublicKey: bea.pk }),
                bea: [], sid: [took('Old chairs'), '🎉 Deal Completed! | The deal for "Old chairs" is done. It was free, so no Beans moved.'],
                chat: [FREE, 'The deal is done.'],
            },
            { step: 'cancelled by the buyer', title: 'Jars', act: txId => cancel(bea, txId), bea: [], sid: [took('Jars'), freeCancelled('Jars')], chat: [FREE, FREE_CANCELLED] },
            { step: 'cancelled by the seller', title: 'Pots', act: txId => cancel(sid, txId), bea: [freeCancelled('Pots')], sid: [took('Pots')], chat: [FREE, FREE_CANCELLED] },
            {
                step: 'a dispute settled for the seller', title: 'Bricks', act: txId => se.resolveEscrowDispute(txId, 'release_to_seller', 'owner:password'),
                bea: [freeRuled('a community admin', 'Bricks', 'done')], sid: [took('Bricks'), freeRuled('a community admin', 'Bricks', 'done')],
                chat: [FREE, 'Dispute arbitrated by a community admin: the deal is done, and it was free, so no Beans moved.'],
            },
            {
                step: 'a dispute settled for the buyer, with a reason', title: 'Tiles', act: txId => se.resolveEscrowDispute(txId, 'refund_to_buyer', olive.pk, { reason: 'It never came' }),
                bea: [freeRuled('Olive', 'Tiles', 'cancelled')], sid: [took('Tiles'), freeRuled('Olive', 'Tiles', 'cancelled')],
                chat: [FREE, 'Dispute arbitrated by Olive: the deal is cancelled, and it was free, so no Beans moved — It never came.'],
            },
            {
                step: 'a dispute split', title: 'Planks', act: txId => se.resolveEscrowDispute(txId, 'split', 'owner:password'),
                bea: [freeRuled('a community admin', 'Planks', 'done')], sid: [took('Planks'), freeRuled('a community admin', 'Planks', 'done')],
                chat: [FREE, 'Dispute arbitrated by a community admin: the deal is done, and it was free, so no Beans moved.'],
            },
            {
                step: 'left open for 8 days: the buyer is nudged', title: 'Seedlings',
                act: txId => {
                    db.prepare("UPDATE marketplace_transactions SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-8 days') WHERE id = ?").run(txId);
                    se.runMarketplaceHygiene();
                },
                bea: ['⏳ Deal Awaiting Completion | "Seedlings" has been under way for over 7 days. Say it is done, or cancel the deal.'],
                sid: [took('Seedlings')], chat: [FREE],
            },
        ];
        assert(steps.length === freeSteps.length, `every way a deal can go is told free and paid (${steps.length} paid, ${freeSteps.length} free)`);
        steps.push(...freeSteps.map(s => ({ ...s, step: `free: ${s.step}`, beans: 0 })));
        await told(bea); await told(sid);
        const freeTold: string[] = [];
        const deals = new Map<string, string>();
        const same = (a: string[], b: string[]) => JSON.stringify(a) === JSON.stringify(b);
        for (const s of steps) {
            const txId = await accept(offer(s.title, s.beans ?? 15));
            deals.set(s.title, txId);
            await s.act(txId);
            await flush();
            const toBea = await told(bea), toSid = await told(sid), chat = chatOf(txId);
            assert(same(toBea, s.bea), `${s.step}: the buyer reads ${JSON.stringify(s.bea)} (${JSON.stringify(toBea)})`);
            assert(same(toSid, s.sid), `${s.step}: the seller reads ${JSON.stringify(s.sid)} (${JSON.stringify(toSid)})`);
            assert(same(chat, s.chat), `${s.step}: the chat keeps ${JSON.stringify(s.chat)} (${JSON.stringify(chat)})`);
            if (s.beans === 0) freeTold.push(...toBea, ...toSid, ...chat);
        }
        // Some of several, each free (core perItemLines.pushTook).
        const pots = createPost('offer', 'goods', 'Seed trays', 'Each one free', 0, 'each', sid.pk, -28.55, 153.5, [], true, undefined, undefined, { unitsLeft: 8 } as any)!.id;
        const some = await call('POST', bea, '/api/marketplace/posts/accept', { postId: pots, buyerPublicKey: bea.pk, hours: 3, itemOption: 'each', expect_c: 0 });
        await flush();
        const toldSome = await told(sid);
        assert(some.status === 200 && same(toldSome, ['🛒 Offer Accepted | Bea took 3 of "Seed trays". It is free, so no Beans move.']),
            `free: three of several (${some.status} ${JSON.stringify(some.status === 200 ? toldSome : some.body)})`);
        freeTold.push(...toldSome, ...chatOf(some.body?.transaction?.id));
        const HELD_OR_MOVED = /held|released|payment|sent back|went back|split|\b0 Beans/i;
        const wrong = freeTold.filter(t => HELD_OR_MOVED.test(t));
        assert(freeTold.length >= 25 && wrong.length === 0, `${freeTold.length} notices and chat lines of free deals read, and none says Beans are held, paid or sent back (${JSON.stringify(wrong)})`);

        // ── 1b. Exactly one Bean ────────────────────────────────────────────────────────────────────────────────────
        console.log('\n--- A deal of exactly 1.00 reads "1 Bean" ---');
        const { dealNotice, dealChatCopy } = await import('./engine/deal-notice-words.js');
        const one: Array<[string, string]> = [
            [dealNotice.accepted('Bea', 'Jam', 100), 'Bea accepted "Jam". 1 Bean is held in trust.'],
            [dealNotice.held('Jam', 100), '1 Bean is held in trust for "Jam"'],
            [dealNotice.released('Jam', 200, 100), 'Payment of 1 Bean was released for "Jam"'],
            [dealNotice.paidOut('Jam', 100), 'Payment of 1 Bean released for "Jam"'],
            [dealChatCopy.held(100), '1 Bean held in trust.'],
            [dealChatCopy.released(100), 'Payment of 1 Bean released to the seller.'],
            // Its neighbours keep the plural.
            [dealChatCopy.held(101), '1.01 Beans held in trust.'],
            [dealNotice.held('Jam', 99), '0.99 Beans are held in trust for "Jam"'],
        ];
        for (const [said, want] of one) assert(said === want, `${want} (${said})`);

        // ── 2. The memos ────────────────────────────────────────────────────────────────────────────────────────────
        console.log('\n--- 2. The ledger\'s memos are records, not reworded here ---');
        const memosOf = (title: string) => {
            const account = `escrow_${deals.get(title)}`;
            return (db.prepare('SELECT memo FROM transactions WHERE from_pubkey = ? OR to_pubkey = ? ORDER BY rowid').all(account, account) as { memo: string }[])
                .map(r => r.memo.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '<post>'));
        };
        const memos: [string, string[]][] = [
            ['Firewood', ['Escrow hold for offer <post>', 'Escrow payout for completed post <post>']],
            ['Ladder', ['Escrow hold for offer <post>', 'Escrow refund for cancelled post <post>']],
            ['Fence', ['Escrow hold for offer <post>', 'Dispute arbitrated by a community admin: released to seller for <post>']],
            ['Gate', ['Escrow hold for offer <post>', 'Dispute arbitrated by Olive: refunded to buyer for <post> (Reason: It never came)']],
        ];
        for (const [title, expected] of memos) assert(same(memosOf(title), expected), `${title}: ${JSON.stringify(expected)} (${JSON.stringify(memosOf(title))})`);

        // ── 3. The deal push with no caller ─────────────────────────────────────────────────────────────────────────
        console.log('\n--- 3. sendPushNotification, kind by kind ---');
        const jam = offer('Jam', 15);
        const kinds: [string, string][] = [
            [SystemMessageType.ESCROW_CREATED, '🤝 Deal Under Way | A deal is under way for "Jam"'],
            [SystemMessageType.ESCROW_FUNDED, '🤝 Beans Held in Trust | 15 Beans are held in trust for "Jam"'],
            [SystemMessageType.ESCROW_RELEASED, '✅ Beans Released! | Payment of 15 Beans released for "Jam"'],
            [SystemMessageType.ESCROW_CANCELLED, '❌ Deal Cancelled | Deal for "Jam" was cancelled. Any Beans held in trust went back to the buyer.'],
        ];
        for (const [kind, says] of kinds) {
            se.sendPushNotification(jam, kind as any, { amount_c: hc(15), actorPubkey: sid.pk } as any, [bea.pk]);
            const now = await told(bea);
            assert(same(now, [says]), `${kind}: ${says} (${JSON.stringify(now)})`);
        }
        const free: [string, string][] = [
            [SystemMessageType.ESCROW_FUNDED, '🤝 Deal Under Way | The deal for "Jam" is under way. It is free, so no Beans move.'],
            [SystemMessageType.ESCROW_RELEASED, '✅ Deal Completed! | The deal for "Jam" is done.'],
            [SystemMessageType.ESCROW_CANCELLED, '❌ Deal Cancelled | Deal for "Jam" was cancelled. It was free, so no Beans moved.'],
        ];
        for (const [kind, says] of free) {
            se.sendPushNotification(jam, kind as any, { amount_c: 0, actorPubkey: sid.pk } as any, [bea.pk]);
            const now = await told(bea);
            assert(same(now, [says]), `${kind}, free: ${says} (${JSON.stringify(now)})`);
        }

        // ── 4. Delete account ───────────────────────────────────────────────────────────────────────────────────────
        console.log('\n--- 4. Delete account with a deal open ---');
        const OPEN = "You can't delete your account while you have a deal under way or a request waiting for an answer. Finish or cancel it first.";
        const dealOpen = await call('POST', bea, '/api/member/purge', { action: 'purge_account' });
        assert(dealOpen.status === 400 && dealOpen.body?.error === OPEN, `with a deal under way: "${OPEN}" (${dealOpen.status} ${JSON.stringify(dealOpen.body)})`);
        const cal = member('Cal', 50);
        createPost('offer', 'goods', "Cal's seeds", 'A packet', hc(1), 'fixed', cal.pk, -28.55, 153.5, [], false);
        const asked = await call('POST', cal, '/api/marketplace/posts/request', { postId: jam, buyerPublicKey: cal.pk });
        const askOpen = await call('POST', cal, '/api/member/purge', { action: 'purge_account' });
        assert(asked.status === 200 && askOpen.status === 400 && askOpen.body?.error === OPEN, `with only a request waiting, the same (${asked.status}, ${askOpen.status} ${JSON.stringify(askOpen.body)})`);
        const inFrench = await call('POST', cal, '/api/member/purge', { action: 'purge_account' }, 'fr');
        assert(inFrench.status === 400 && /accord en cours/.test(inFrench.body?.error ?? '') && !/account|deal/.test(inFrench.body?.error ?? ''),
            `and in French for a member who reads French (${JSON.stringify(inFrench.body)})`);
        assert((db.prepare('SELECT status FROM members WHERE public_key = ?').get(cal.pk) as any)?.status === 'active', 'and the account is as it was');

        // ── 5. Deals switched off ───────────────────────────────────────────────────────────────────────────────────
        console.log('\n--- 5. A community with deals switched off ---');
        assert(featureOffMessage('escrow') === 'Deals in Beans are switched off on this node, so nothing here is bought or sold for Beans.', `its sentence says deals (${featureOffMessage('escrow')})`);

        // ── 6. The sweep ────────────────────────────────────────────────────────────────────────────────────────────
        console.log('\n--- 6. No retired money word in anything kept ---');
        const kept = [
            ...(db.prepare('SELECT title, body FROM push_notices').all() as any[]).flatMap(r => [r.title, r.body]),
            ...(db.prepare("SELECT ciphertext FROM messages WHERE type = 'system'").all() as any[]).map(r => r.ciphertext),
        ] as string[];
        const bad = [...new Set(kept.filter(t => RETIRED.test(t) || RETIRED_AS_WRITTEN.test(t)))];
        assert(kept.length >= 40 && bad.length === 0, `${kept.length} titles, bodies and chat lines read, none with a retired word (${JSON.stringify(bad)})`);
    } finally {
        (globalThis as any).fetch = realFetch;
    }
    console.log(`\n${passed}/${run} passed`);
    process.exit(passed === run ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });

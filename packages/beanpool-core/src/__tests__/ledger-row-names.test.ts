/**
 * Every kind of row the server writes on a member's Ledger, and the name core gives it (design 2.8, sweep A7): one table,
 * read by both apps through `ledgerRowName`. Each kind names the server file and the words there that write its note, and
 * the test reads them: a note reworded on the server fails here, where its row would otherwise lose its name. The last test
 * finds every call in the server that writes a row, so a new kind of row fails here until this table names it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ledgerNoteListing, ledgerPeerName, ledgerRowName, type LedgerRowFacts } from '../money-words.js';

const SERVER = new URL('../../../../apps/server/src/', import.meta.url);
const server = (file: string) => readFileSync(new URL(file, SERVER), 'utf8');

const DEAL_ACCOUNT = 'escrow_11111111-1111-4111-8111-111111111111';
const POST = '22222222-2222-4222-8222-222222222222';
const MIA = 'b'.repeat(64);
const TITLE = 'Fix the gate';

/** `[the server file, the words in it that write the note, the note as written]` */
type Kind = readonly [file: string, source: string, note: string];

const DEAL_IN: Kind[] = [
    ['engine/escrow.ts', '`Escrow hold for offer ${post.id}`', `Escrow hold for offer ${POST}`],
    ['engine/escrow.ts', '`Escrow hold for approved deal ${row.post_id}`', `Escrow hold for approved deal ${POST}`],
    ['engine/escrow.ts', '`Adjust escrow for ${finalHours} hours`', 'Adjust escrow for 3 hours'],
];
const DEAL_OUT: ReadonlyArray<readonly [...Kind, buyer: boolean]> = [
    ['engine/escrow.ts', '`Escrow payout for completed post ${row.post_id}`', `Escrow payout for completed post ${POST}`, false],
    ['engine/escrow.ts', '`Escrow refund for cancelled post ${row.post_id}`', `Escrow refund for cancelled post ${POST}`, true],
    ['engine/posts.ts', '`Escrow refund for removed post`', 'Escrow refund for removed post', true],
    ['engine/escrow.ts', '`Refund unearned escrow for ${finalHours} hours`', 'Refund unearned escrow for 1 hours', true],
    ['engine/escrow.ts', ': released to seller for ${row.post_id}', `Dispute arbitrated by Sam: released to seller for ${POST}`, false],
    ['engine/escrow.ts', ': refunded to buyer for ${row.post_id}', `Dispute arbitrated by Sam: refunded to buyer for ${POST} (Reason: late)`, true],
    ['engine/escrow.ts', ': 50% split refund to buyer for ${row.post_id}', `Dispute arbitrated by Sam: 50% split refund to buyer for ${POST}`, true],
    ['engine/escrow.ts', ': 50% split payout to seller for ${row.post_id}', `Dispute arbitrated by Sam: 50% split payout to seller for ${POST}`, false],
];

/** A pledge to a project, and every way its Beans come back out. */
const PLEDGES: ReadonlyArray<readonly [...Kind, incoming: boolean, text: string, shown: string]> = [
    ['routes/commons.ts', "memo || 'Project Pledge'", 'Project Pledge', false, 'Pledge to a project', ''],
    ['routes/treasury.ts', "memo || 'Enterprise Pledge'", 'Enterprise Pledge', false, 'Pledge to a project', ''],
    // A backer's own words stay as their note.
    ['routes/commons.ts', 'pledgeToProject(txId, projectId, actor, parsedAmount, memo ||', 'For the new roof', false, 'Pledge to a project', 'For the new roof'],
    ['db/db.ts', "'Escrow Refund: Project Deleted'", 'Escrow Refund: Project Deleted', true, 'Pledge returned: the project was cancelled', ''],
    ['db/db.ts', "'Escrow Release: Funding Goal Reached'", 'Escrow Release: Funding Goal Reached', true, 'Pledges to the project', ''],
    ['engine/unfunded-pledges.ts', '`Pledge returned: "${project}" didn\'t reach its goal by its end date`', 'Pledge returned: "Roof" didn\'t reach its goal by its end date', true,
        "Pledge returned: Roof didn't reach its goal", ''],
    ['engine/stranded-pledges.ts', '`Pledge returned: "${s.title}" had already reached its goal, so this pledge never reached it`',
        'Pledge returned: "Roof" had already reached its goal, so this pledge never reached it', true, 'Pledge returned: Roof had already reached its goal', ''],
];
/** This community's own hold for a purchase in another one, under the key it made for it: the Beans held, and given back when the purchase is let go. */
const KEY = '33333333-3333-4333-8333-333333333333';
const PURCHASES: ReadonlyArray<readonly [...Kind, incoming: boolean, text: string]> = [
    ['federation-settlement-exchange.ts', '`Cross-community purchase hold (${input.key})`', `Cross-community purchase hold (xn-${KEY})`, false, 'Purchase in another community'],
    ['federation-settlement-exchange.ts', '`Released cross-community hold (${key})`', `Released cross-community hold (xn-${KEY})`, true, 'Sent back to you: Purchase in another community'],
];
/** From another community's bridge account: a sale to it, and a purchase it could not complete. */
const BRIDGE: ReadonlyArray<readonly [...Kind, shown: string]> = [
    ['federation-settlement-exchange.ts', '`Cross-community sale (${key})`', `Cross-community sale (xn-${KEY})`, 'Cross-community sale'],
    ...[
        'Refunded — the other community had reached its credit limit',
        'Refunded — the other community did not complete the sale',
        'Refunded — this purchase could not be confirmed with the other community',
        'Refunded — this cross-community purchase could not be completed',
    ].map((why) => ['federation-settlement-exchange.ts', `return '${why}'`, `${why} (xn-${KEY})`, why] as const),
];
/** Beans to or from the Commons. */
const COMMONS: Kind[] = [
    ['engine/audit.ts', '`Circulation fee (demurrage, ${ev.epochsPassed}d)`', 'Circulation fee (demurrage, 30d)'],
    ['engine/names-debts.ts', "PAID_TO_COMMONS_MEMO = 'Paid to the Commons'", 'Paid to the Commons'],
    ['state-engine.ts', "'Working off a debt to the Commons'", 'Working off a debt to the Commons'],
    ['engine/member-wizards.ts', '`Donation to Commons on member offboarding: ', 'Donation to Commons on member offboarding: Ann'],
    ['state-engine.ts', '`Confiscate credit for pruned user: ${who}`', 'Confiscate credit for pruned user: Ann'],
    ['state-engine.ts', '`Return balance to Commons for self-purged user: ${who}`', 'Return balance to Commons for self-purged user: Ann'],
    ['state-engine.ts', '`Settle bad debt for pruned user: ${who}`', 'Settle bad debt for pruned user: Ann'],
    ['state-engine.ts', '`Settle bad debt for self-purged user: ${who}`', 'Settle bad debt for self-purged user: Ann'],
    ['state-engine.ts', '`Surplus swept to Commons above working capital ceiling (', 'Surplus swept to Commons above working capital ceiling (100 Beans)'],
    ['state-engine.ts', '`Final wind-up sweep from ', 'Final wind-up sweep from abcd1234'],
    ['routes/treasury.ts', '`Surplus swept to Commons from ', 'Surplus swept to Commons from abcd1234'],
    ['decisions-engine.ts', '`Commons grant: ', 'Commons grant: Tools'],
    ['decisions-engine.ts', '`Hardship grant: ', 'Hardship grant: Rent'],
    ['decisions-engine.ts', '`Deficit write-off: ', 'Deficit write-off: Cafe'],
    ['federation-commission.ts', '`Commissioning across the ', 'Commissioning across the Riverside boundary'],
    ['federation-settlement-exchange.ts', '`Refunded cross-community fee (${key})`', 'Refunded cross-community fee (k)'],
    ['engine/unfunded-pledges.ts', "'Pledge from a closed account, returned to the Commons'", 'Pledge from a closed account, returned to the Commons'],
];
/** Between two people, an enterprise among them. */
const PEOPLE: Kind[] = [
    ['routes/community.ts', "transfer(from, to, parsedAmount, memo || ''", 'Thanks for the lemons'],
    ['engine/bills.ts', 'billLines.memo(bill.what_for)', 'Bill · Power, October'],
    ['engine/standing-deals.ts', 'standingLines.memo(sd.period_unit, title, n)', 'Standing deal · Room · week 4'],
    ['engine/standing-deals.ts', 'standingLines.memoLowered(sd.period_unit, title, n, amount, sd.beans_per_period_c)', 'Standing deal · Room · week 4 · 10 of 20 Beans by agreement'],
    ['state-engine.ts', '`Deferred wage claim payout for ${claim.post_id', 'Deferred wage claim payout for keeper work'],
    ['decisions-engine.ts', 'transfer(ent, to, amount, decision.title', 'Pay the cook'],
    ['engine/member-wizards.ts', '`Offboarding gift from ', 'Offboarding gift from Ann'],
];

const deal = (status: string | null, buyer: boolean, name: string | null = 'Mia') => ({ status, title: TITLE, name, buyer });
const name = (facts: LedgerRowFacts) => ledgerRowName(facts);
const pinned = ([file, source]: Kind) => expect(server(file), `${file} writes ${source}`).toContain(source);

describe('a Market deal row is named from the deal state, never by the node note', () => {
    it('Beans into trust: held while under way, paid once done, held then sent back once cancelled', () => {
        const want = {
            pending: ['Held in trust: Fix the gate (for Mia)', false],
            completed: ['Paid Mia: Fix the gate', false],
            cancelled: ['Held, then sent back: Fix the gate', true],
            requested: ['Market deal: Fix the gate', false],
        } as const;
        for (const kind of DEAL_IN) {
            pinned(kind);
            for (const [status, [text, quiet]] of Object.entries(want)) {
                expect(name({ incoming: false, account: DEAL_ACCOUNT, memo: kind[2], deal: deal(status, true) }), `${kind[2]} ${status}`).toEqual({ text, quiet, note: '' });
            }
        }
    });

    it('Beans out of trust: the seller was paid, the buyer got them back', () => {
        for (const [file, source, note, buyer] of DEAL_OUT) {
            pinned([file, source, note]);
            const status = note.startsWith('Escrow refund') || note.includes('refunded to buyer') ? 'cancelled' : 'completed';
            expect(name({ incoming: true, account: DEAL_ACCOUNT, memo: note, deal: deal(status, buyer) }), note).toEqual({
                text: buyer ? 'Sent back to you: Fix the gate' : 'Mia paid you: Fix the gate', quiet: status === 'cancelled', note: '',
            });
        }
        expect(name({ incoming: true, account: DEAL_ACCOUNT, deal: deal('completed', false, null) })?.text).toBe('The buyer paid you: Fix the gate');
    });

    it('with no deal held by the app, every deal row reads "Market deal" and never "Held in trust"', () => {
        for (const [, , note] of DEAL_IN) expect(name({ incoming: false, account: DEAL_ACCOUNT, memo: note }), note).toEqual({ text: 'Market deal', quiet: false, note: '' });
        for (const [, , note] of DEAL_OUT) expect(name({ incoming: true, account: DEAL_ACCOUNT, memo: note }), note).toEqual({ text: 'Market deal', quiet: false, note: '' });
        // A row with no note at all is not called a pledge.
        expect(name({ incoming: false, account: DEAL_ACCOUNT, memo: '' })?.text).toBe('Market deal');
    });
});

describe('the other rows of an account of its own', () => {
    it('a pledge and its return', () => {
        for (const [file, source, note, incoming, text, shown] of PLEDGES) {
            pinned([file, source, note]);
            expect(name({ incoming, account: DEAL_ACCOUNT, memo: note }), note).toEqual({ text, quiet: false, note: shown });
        }
    });

    it('a purchase in another community: held under the key this node made, and sent back when it is let go', () => {
        for (const [file, source, note, incoming, text] of PURCHASES) {
            pinned([file, source, note]);
            for (const prefix of ['xn-', 'xc-']) {
                expect(name({ incoming, account: `escrow_${prefix}${KEY}`, memo: note }), `${note} ${prefix}`).toEqual({ text, quiet: false, note: '' });
            }
        }
    });

    it('the Commons and another community are named, with the note the node wrote', () => {
        for (const kind of COMMONS) {
            pinned(kind);
            expect(name({ incoming: false, account: 'COMMONS_POOL', memo: kind[2] }), kind[2]).toEqual({ text: 'The Commons', quiet: false, note: kind[2] });
        }
        for (const [file, source, note, shown] of BRIDGE) {
            pinned([file, source, note]);
            expect(name({ incoming: true, account: 'bridge_peer', memo: note }), note).toEqual({ text: 'Another community', quiet: false, note: shown });
        }
        // The settlement's key is the node's own, not a word for the member: it is not shown.
        expect(name({ incoming: true, account: 'COMMONS_POOL', memo: `Refunded cross-community fee (xn-${KEY})` })?.note).toBe('Refunded cross-community fee');
    });

    it('a row between two people is not named here: each app names the person, with the note', () => {
        for (const kind of PEOPLE) {
            pinned(kind);
            for (const incoming of [true, false]) expect(name({ incoming, account: MIA, memo: kind[2] }), kind[2]).toBeNull();
        }
    });
});

describe('the listing a note names (both apps ask ledgerNoteListing, and nothing else reads an id out of a note)', () => {
    const PURCHASE_ACCOUNTS = [`escrow_xn-${KEY}`, `escrow_xc-${KEY}`];

    it("a Market deal's note: the listing in it, or none where it names none", () => {
        for (const [, , note] of [...DEAL_IN, ...DEAL_OUT]) {
            const found = ledgerNoteListing({ account: DEAL_ACCOUNT, memo: note });
            expect(found?.id ?? null, note).toBe(note.includes(POST) ? POST : null);
            if (found) expect(found.before + found.id + found.after, note).toBe(note);
        }
    });

    it("another community's purchase, a pledge, the Commons and a bridge name none: an id there is not a listing's", () => {
        for (const account of PURCHASE_ACCOUNTS) {
            for (const [, , note] of PURCHASES) expect(ledgerNoteListing({ account, memo: note }), note).toBeNull();
            // Not even under a deal's own words: that hold is never a Market deal's.
            expect(ledgerNoteListing({ account, memo: `Escrow hold for offer ${POST}` })).toBeNull();
        }
        for (const [, , note] of PLEDGES) expect(ledgerNoteListing({ account: DEAL_ACCOUNT, memo: `${note} ${POST}` }), note).toBeNull();
        for (const [, , note] of BRIDGE) expect(ledgerNoteListing({ account: 'bridge_peer', memo: note }), note).toBeNull();
        for (const [, , note] of COMMONS) expect(ledgerNoteListing({ account: 'COMMONS_POOL', memo: `${note} ${POST}` }), note).toBeNull();
        expect(ledgerNoteListing({ account: 'COMMONS_POOL', memo: `Refunded cross-community fee (xn-${KEY})` })).toBeNull();
    });

    it('between two people: the listing the note names, as before, and never a settlement key', () => {
        expect(ledgerNoteListing({ account: MIA, memo: `Paid for ${POST} thanks` })).toEqual({ id: POST, before: 'Paid for ', after: ' thanks' });
        expect(ledgerNoteListing({ account: MIA, memo: `Deferred wage claim payout for ${POST}` })?.id).toBe(POST);
        expect(ledgerNoteListing({ account: MIA, memo: `About xn-${KEY}` })).toBeNull();
        for (const memo of ['Thanks for the lemons', '', null, undefined]) expect(ledgerNoteListing({ account: MIA, memo })).toBeNull();
    });

    it("neither app's Ledger looks for an id in a note itself", () => {
        for (const file of ['native/app/(tabs)/ledger.tsx', 'pwa/src/pages/LedgerPage.tsx']) {
            const page = readFileSync(new URL(`../../${file}`, SERVER), 'utf8');
            expect(page, file).toContain('ledgerNoteListing(');
            expect(page, `${file} has an id pattern of its own`).not.toMatch(/\{8\}-/);
        }
    });
});

describe('every call in the server that writes a Ledger row', () => {
    const WRITES = /\b(?:transfer|transferFn|mustTransfer|moveToCommons|payFromCommons)\(|INSERT (?:OR \w+ )?INTO transactions\b/g;
    /** Calls that hand on a note written elsewhere, by a piece of the call: where it is written, or why it is no row of a member's own. */
    const HANDED_ON: ReadonlyArray<readonly [file: string, call: string, why: string]> = [
        ['db/db.ts', 'txId, fromPubkey, escrowPubkey, amount, memo,', 'pledgeToProject: PLEDGES pins both callers'],
        ['engine/escrow.ts', 'h.amount_c, h.memo,', 'openHold: DEAL_IN pins both callers'],
        ['engine/escrow.ts', 'p.amount_c, p.memo,', 'payStandingPeriod: PEOPLE pins its note'],
        ['engine/stranded-pledges.ts', 's.escrow, o.backer, o.amount_c, memo,', 'PLEDGES pins its note'],
        ['engine/unfunded-pledges.ts', 's.escrow, o.backer, o.amount_c, memo,', 'PLEDGES pins its note'],
        ['engine/unfunded-pledges.ts', 'escrow, amount, CLOSED_ACCOUNT_PLEDGE_MEMO', 'COMMONS pins its note'],
        ['engine/escrow-write-off.ts', 'escrowId, amount, memo,', 'the Commons to a hold: on no member\'s Ledger'],
        ['engine/sync.ts', 'tx.id, tx.from, tx.to, tx.amount_c,', 'a copy of a row another server wrote'],
        ['federation-settlement-exchange.ts', '(from, to, amount, memo,', 'mustTransfer itself'],
        ['federation-settlement-exchange.ts', '`${reversalMemo(reason)} (${key})`', 'BRIDGE pins its four notes'],
        ['federation-settlement-exchange.ts', '`Cross-community purchase (${key})`', 'a hold to a bridge: on no member\'s Ledger'],
        ['federation-settlement-exchange.ts', '`Cross-community purchase fee (${key})`', 'a hold to the Commons: on no member\'s Ledger'],
        ['state-engine.ts', '(...args)', 'the hook that calls transfer'],
        ['state-engine.ts', '(from, amount, memo)', 'the hook that calls moveToCommons'],
        ['state-engine.ts', '(from, to, amount, senderFloor, feeExempt)', 'transfer itself'],
        ['state-engine.ts', 'built.memo', 'transfer and payFromCommons themselves'],
        ['state-engine.ts', '(from, amount, fromFloor)', 'moveToCommons itself'],
        ['state-engine.ts', 'txn.memo', 'moveToCommons itself'],
        ['state-engine.ts', 'claim.keeper_pubkey, claim.amount_c, memo,', 'PEOPLE pins its note'],
        ['state-engine.ts', 'memberPubkey, beans, PAID_TO_COMMONS_MEMO,', 'COMMONS pins its note'],
    ];

    /** Each call in `text` that writes a row, on one line; for a prepared INSERT, the arguments of its first .run(…). */
    function writes(text: string): string[] {
        const out: string[] = [];
        for (const m of text.matchAll(WRITES)) {
            const line = text.slice(text.lastIndexOf('\n', m.index) + 1, m.index);
            // Words about a call (a comment), or the function's own first line.
            if (/^\s*(?:\*|\/\*)|\/\/ |\bfunction $/.test(line)) continue;
            const open = m[0].startsWith('INSERT') ? text.indexOf('.run(', m.index) + 4 : m.index + m[0].length - 1;
            let end = open;
            for (let depth = 0; end < text.length; end++) {
                if (text[end] === '(') depth++;
                else if (text[end] === ')' && --depth === 0) break;
            }
            out.push(text.slice(m[0].startsWith('INSERT') ? open : m.index, end + 1).replace(/\s+/g, ' '));
        }
        return out;
    }

    it('writes a note this table names, so no kind of row is left without its name', () => {
        const named: ReadonlyArray<readonly [file: string, source: string, ...rest: unknown[]]> =
            [...DEAL_IN, ...DEAL_OUT, ...PLEDGES, ...PURCHASES, ...BRIDGE, ...COMMONS, ...PEOPLE];
        const files = readdirSync(fileURLToPath(SERVER), { recursive: true, encoding: 'utf8' }).map((f) => f.replace(/\\/g, '/'))
            .filter((f) => f.endsWith('.ts') && !/(?:^|\/)test-|test-harness|\.test\.|__tests__/.test(f));
        const unnamed: string[] = [];
        const used = new Set<string>();
        let calls = 0;
        for (const file of files) {
            for (const call of writes(server(file))) {
                calls++;
                if (named.some(([f, source]) => f === file && call.includes(source))) continue;
                const handed = HANDED_ON.find(([f, piece]) => f === file && call.includes(piece));
                if (handed) used.add(`${handed[0]} ${handed[1]}`);
                else unnamed.push(`${file}: ${call.slice(0, 200)}`);
            }
        }
        expect(unnamed, 'a row the server writes under a note this table does not name').toEqual([]);
        // The scan still finds the calls, and nothing above excuses a call that is gone.
        expect(calls).toBeGreaterThan(40);
        expect(HANDED_ON.map(([f, piece]) => `${f} ${piece}`).filter((k) => !used.has(k)), 'handed on, but no longer there').toEqual([]);
    });
});

describe('what a row between two accounts calls the other one', () => {
    it.each([
        ['a member on the list', { name: 'Mia', enterprise: false }, 'Mia'],
        ['a member, before any node said', { name: 'Mia' }, 'Mia'],
        ['an enterprise', { name: 'Riverside Eggs', enterprise: true }, 'Riverside Eggs'],
        ['an enterprise with no name to show', { name: null, enterprise: true }, 'An enterprise'],
        ['a person no longer on the list', { name: null, enterprise: false }, 'Someone'],
        ['an account nobody has said anything of', { name: ' ', enterprise: null }, 'A member or an enterprise'],
    ])('%s', (_who, peer, want) => expect(ledgerPeerName(peer)).toBe(want));
});

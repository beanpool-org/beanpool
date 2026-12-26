/**
 * Every kind of row the server writes on a member's Ledger, and the name core gives it (design 2.8, sweep A7): one table,
 * read by both apps through `ledgerRowName`. Each kind names the server file and the words there that write its note, and
 * the test reads them: a note reworded on the server fails here, where its row would otherwise lose its name.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ledgerRowName, type LedgerRowFacts } from '../money-words.js';

const server = (file: string) => readFileSync(new URL(`../../../../apps/server/src/${file}`, import.meta.url), 'utf8');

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
    ['engine/escrow.ts', '`Refund unearned escrow for ${finalHours} hours`', 'Refund unearned escrow for 1 hours', true],
    ['engine/escrow.ts', ': released to seller for ${row.post_id}', `Dispute arbitrated by Sam: released to seller for ${POST}`, false],
    ['engine/escrow.ts', ': refunded to buyer for ${row.post_id}', `Dispute arbitrated by Sam: refunded to buyer for ${POST} (Reason: late)`, true],
    ['engine/escrow.ts', ': 50% split refund to buyer for ${row.post_id}', `Dispute arbitrated by Sam: 50% split refund to buyer for ${POST}`, true],
    ['engine/escrow.ts', ': 50% split payout to seller for ${row.post_id}', `Dispute arbitrated by Sam: 50% split payout to seller for ${POST}`, false],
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

    it('a pledge and its return', () => {
        for (const [file, source, note, incoming, text, shown] of PLEDGES) {
            pinned([file, source, note]);
            expect(name({ incoming, account: DEAL_ACCOUNT, memo: note }), note).toEqual({ text, quiet: false, note: shown });
        }
    });

    it('a purchase from another community, held under the key this node made', () => {
        pinned(['federation-settlement-exchange.ts', '`Cross-community purchase hold (${input.key})`', '']);
        for (const prefix of ['xn-', 'xc-']) {
            expect(name({ incoming: false, account: `escrow_${prefix}33333333-3333-4333-8333-333333333333`, memo: 'Cross-community purchase hold (k)' }))
                .toEqual({ text: 'Purchase in another community', quiet: false, note: '' });
        }
    });

    it('the Commons and another community are named, with the note the node wrote', () => {
        const commons: Kind[] = [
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
        for (const kind of commons) {
            pinned(kind);
            expect(name({ incoming: false, account: 'COMMONS_POOL', memo: kind[2] }), kind[2]).toEqual({ text: 'The Commons', quiet: false, note: kind[2] });
        }
        expect(name({ incoming: true, account: 'bridge_peer', memo: 'Cross-community purchase (k)' })?.text).toBe('Another community');
    });

    it('a row between two people is not named here: each app names the person, with the note', () => {
        const people: Kind[] = [
            ['routes/community.ts', "transfer(from, to, parsedAmount, memo || ''", 'Thanks for the lemons'],
            ['engine/bills.ts', 'billLines.memo(bill.what_for)', 'Bill · Power, October'],
            ['engine/standing-deals.ts', 'standingLines.memo(sd.period_unit, title, n)', 'Standing deal · Room · week 4'],
            ['state-engine.ts', '`Deferred wage claim payout for ${claim.post_id', 'Deferred wage claim payout for keeper work'],
            ['decisions-engine.ts', 'transfer(ent, to, amount, decision.title', 'Pay the cook'],
            ['engine/member-wizards.ts', '`Offboarding gift from ', 'Offboarding gift from Ann'],
        ];
        for (const kind of people) {
            pinned(kind);
            for (const incoming of [true, false]) expect(name({ incoming, account: MIA, memo: kind[2] }), kind[2]).toBeNull();
        }
    });
});

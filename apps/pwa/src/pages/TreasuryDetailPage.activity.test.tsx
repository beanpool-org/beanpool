/**
 * An enterprise's Recent Activity and its Income & Spend (sweep 23 Dec 2026, row D): each row says what happened in the Ledger's
 * words, from the facts the node sends this reader (core enterpriseRowName; what each reader is sent is the server's,
 * apps/server test-enterprise-row-words.ts). A keeper read "Escrow hold for offer <id>", and any other member only "Transfer".
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { EnterpriseRowFacts } from '@beanpool/core';
import { TreasuryDetailPage } from './TreasuryDetailPage';
import * as api from '../lib/api';

vi.mock('../lib/sync', () => ({ onSyncActivity: vi.fn(() => () => {}) }));
vi.mock('../components/EnterpriseDecisions', () => ({ EnterpriseDecisions: () => null }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const ENT = 'enterprise-bakery';
const at = (n: number) => new Date(Date.UTC(2026, 11, 20, 10, n)).toISOString();
const deal = (status: string, buyer: boolean, title?: string) => ({ status, buyer, ...(title ? { title } : {}) });

const KEEPER_ROWS: EnterpriseRowFacts[] = [
    { incoming: false, kind: 'deal', name: 'Mia', deal: deal('pending', true, 'Flour') },
    { incoming: false, kind: 'deal', name: 'Mia', deal: deal('cancelled', true, 'Yeast') },
    { incoming: true, kind: 'deal', name: 'Rob', deal: deal('completed', false, 'Rye loaf') },
    { incoming: true, kind: 'member', name: 'Rob', memo: 'For the oven' },
    { incoming: false, kind: 'commons', reason: 'surplus' },
];
/** The same rows as the node sends them to a member who is on none of them. */
const MEMBER_ROWS: EnterpriseRowFacts[] = [
    { incoming: false, kind: 'deal', deal: deal('pending', true) },
    { incoming: false, kind: 'deal', deal: deal('cancelled', true) },
    { incoming: true, kind: 'deal', deal: deal('completed', false) },
    { incoming: true, kind: 'member' },
    { incoming: false, kind: 'commons', reason: 'surplus' },
];

/** What a node not updated yet sends a keeper of the same moves: `flow` with the raw note, and a book with no `row`. */
const ID = '05dcf638-2a56-4c1e-9d3b-7f1f0a6b2c11';
const OLDER = [
    { incoming: false, counterparty: `escrow_${ID}`, counterpartyName: 'Escrow', memo: `Escrow hold for offer ${ID}` },
    { incoming: true, counterparty: 'ab'.repeat(32), counterpartyName: 'Dan', memo: 'Veggie box' },
    { incoming: true, counterparty: 'bridge_12D3KooWExamplePeer', counterpartyName: 'Federation Bridge (12D3KooWExamplePeer)', memo: `Cross-community sale (xn-${ID})` },
];

async function open(reader: string, rows: EnterpriseRowFacts[], older?: typeof OLDER) {
    vi.spyOn(api, 'getTreasury').mockResolvedValue({
        publicKey: ENT, name: 'Riverside Bakery', purpose: 'Bread', status: 'active', paused: false, lifecycle: 'ongoing', balance_c: 5000, creditLine_c: 0,
        keepers: [{ publicKey: 'keeper-kit', callsign: 'Kit', role: 'lead', backing_c: 0 }], posts: [],
        flow: older ? older.map(({ incoming, memo }, i) => ({ amount_c: 2000, memo, timestamp: at(i), incoming })) : rows.map((facts, i) => ({ ...facts, amount_c: 2000, timestamp: at(i) })),
    } as any);
    vi.spyOn(api, 'getEnterpriseLedger').mockResolvedValue({
        enterprise: { publicKey: ENT, name: 'Riverside Bakery', status: 'active', paused: false, balance_c: 5000 }, period: { since: null, until: null },
        summary: { totalIncome: 0, totalSpend: 0, netChange: 0, startingBalance: 0, endingBalance: 5000, transactionCount: rows.length },
        // The entry's own memo is the node's note, as it is kept: the page must not show it.
        entries: (older ?? rows.map(row => ({ incoming: row.incoming, counterparty: 'escrow_x', counterpartyName: 'Escrow', memo: `Escrow hold for offer ${ID}`, row }))).map(({ incoming, ...entry }, i) => ({
            id: `e${i}`, timestamp: at(i), direction: incoming ? 'income' : 'spend', amount_c: 2000, fee_c: 0, netAmount: 2000, ...entry, runningBalance: 5000, authSigner: null,
        })),
    } as any);
    await act(async () => { render(<TreasuryDetailPage identity={{ publicKey: reader, callsign: 'Reader' } as any} pubkey={ENT} onBack={() => {}} />); });
    await act(async () => { fireEvent.click(await screen.findByTestId('shopfront-money-toggle')); });
}
/** The Recent Activity card's text, and the Income & Spend rows' cells. */
const activity = () => screen.getByText(/Recent Activity/).parentElement!.textContent ?? '';
const book = () => within(screen.getByRole('table')).getAllByRole('row').slice(1).map(r => r.textContent ?? '');

describe("an enterprise's rows on its page", () => {
    it('to a keeper: held, sent back, paid and by whom, with the deal\'s name', async () => {
        await open('keeper-kit', KEEPER_ROWS);
        const said = activity();
        for (const line of ['Held in trust: Flour (for Mia)', 'Held, then sent back: Yeast', 'Rob paid: Rye loaf', 'Received from Rob', 'For the oven', 'The Commons', 'Surplus sent to the Commons']) {
            expect(said).toContain(line);
        }
        const rows = book();
        expect(rows).toHaveLength(KEEPER_ROWS.length);
        expect(rows.some(r => r.includes('Held in trust: Flour (for Mia)'))).toBe(true);
        expect(rows.some(r => r.includes('For the oven') && r.includes('Rob'))).toBe(true);
        expect(document.body.textContent).not.toMatch(/escrow|05dcf638|Transfer/i);
    });

    it('to any other member: what happened to the Beans, with no name and no title', async () => {
        await open('member-ann', MEMBER_ROWS);
        const said = activity();
        for (const line of ['Held in trust: Market deal (for the seller)', 'Held, then sent back: Market deal', 'The buyer paid: Market deal', 'Received from a member']) expect(said).toContain(line);
        expect(document.body.textContent).not.toMatch(/escrow|05dcf638|Transfer|Mia|Rob|Flour/i);
    });

    it('a cancelled deal\'s row is quiet; the others keep the colour of the way they went', async () => {
        await open('keeper-kit', KEEPER_ROWS);
        // The quiet ink that still reads in Light (nature-500 on white is 3.28:1, under the 4.5 it needs).
        expect(screen.getAllByText('Held, then sent back: Yeast').some(el => el.className.includes('text-nature-600'))).toBe(true);
        expect(screen.getAllByText('Rob paid: Rye loaf').every(el => !el.className.includes('text-nature-600'))).toBe(true);
    });

    it('a node not updated yet: "Received" and "Sent" in Recent Activity, the names and people\'s notes in Income & Spend, never the node\'s note', async () => {
        await open('keeper-kit', [], OLDER);
        expect(activity()).toMatch(/Sent.*Received.*Received/);
        expect(activity()).not.toContain('Veggie box');
        const [hold, dan, sale] = book();
        expect(hold).toContain('Market deal');
        expect(dan).toMatch(/Veggie box.*Dan/);
        expect(sale).toContain('Another community');
        expect(document.body.textContent).not.toMatch(/escrow|05dcf638|xn-|12D3|cross-community|Transfer/i);
    });
});

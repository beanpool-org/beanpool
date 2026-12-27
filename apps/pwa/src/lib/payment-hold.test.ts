/**
 * Every web screen that calls a write that moves Beans or credit line with no payment id holds its form on a lost answer
 * (lib/payment-hold.ts), as the phone's (apps/native utils/__tests__/payment-hold.test.ts): read from source, so a new
 * caller of one of these writes fails here until it holds too. The four are rendered for real in
 * pages/LedgerPage.payment-hold.test.tsx and pages/TreasuryDetailPage.payment-hold.test.tsx; each form's read of the node
 * is core's (packages/beanpool-core/src/payment-hold.ts), held to its table by the phone's test.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

const SRC = path.resolve(__dirname, '..');
const source = (rel: string) => fs.readFileSync(path.join(SRC, rel), 'utf8');

/** Every .ts/.tsx under src outside tests, as a path from src. */
function sourceFiles(dir = ''): string[] {
    return fs.readdirSync(path.join(SRC, dir), { withFileTypes: true }).flatMap((d) => {
        const rel = path.join(dir, d.name);
        if (d.isDirectory()) return d.name === '__tests__' ? [] : sourceFiles(rel);
        return /\.tsx?$/.test(d.name) && !/\.test\.tsx?$|test-support|\.d\.ts$/.test(d.name) ? [rel.split(path.sep).join('/')] : [];
    });
}

// [screen, the write it awaits, its hold, its pay button's data-testid]
const TABLE: Array<[string, string, string, string]> = [
    ['pages/LedgerPage.tsx', 'sendTransfer', 'payHold', 'send-confirm'],
    ['pages/LedgerPage.tsx', 'giveCreditLine', 'payHold', 'gift-confirm'],
    ['pages/TreasuryDetailPage.tsx', 'treasuryPledge', 'pledgeHold', 'pledge-confirm'],
    ['pages/TreasuryDetailPage.tsx', 'treasurySweep', 'sweepHold', 'sweep-confirm'],
];

describe('every web screen that calls a write that moves Beans with no payment id holds its form on a lost answer', () => {
    it('the screens that call one are exactly these', () => {
        const writes = [...new Set(TABLE.map(([, fn]) => fn))];
        const callers = sourceFiles().flatMap((rel) => {
            const src = source(rel);
            return writes.filter((fn) => new RegExp(`\\bawait ${fn}\\(`).test(src)).map((fn) => `${rel} ${fn}`);
        }).sort();
        expect(callers).toEqual(TABLE.map(([file, fn]) => `${file} ${fn}`).sort());
    });

    it.each(TABLE)('%s: %s holds its form (%s) and its button is off while held', (file, fn, hold, button) => {
        const src = source(file);
        expect(src).toContain(`const ${hold} = usePaymentHold();`);
        const call = src.indexOf(`await ${fn}(`);
        expect(call, 'the await').toBeGreaterThan(-1);
        // A press that slips past (a fast double tap, Enter in the box) is refused in the handler, before the write.
        const refuse = src.lastIndexOf(`if (${hold}.held) return;`, call);
        expect(refuse, 'the handler refuses a press while held').toBeGreaterThan(-1);
        expect(src.slice(refuse, call)).not.toMatch(/\n {4}(?:async )?function |\n {4}const handle/);
        // A lost answer holds (lib/lost-answer.ts writeAnswerLost), with the press's "before": the rows the app was handed.
        const caught = src.indexOf('} catch', call);
        const catchBlock = src.slice(caught, src.indexOf('\n        }\n', caught));
        expect(catchBlock).toContain('writeAnswerLost(');
        expect(catchBlock).toContain(`${hold}.hold(`);
        expect(src.slice(refuse, call)).toMatch(fn === 'giveCreditLine' ? /const roomBefore = giftOffer\?\.room;/ : new RegExp(`${hold}\\.seenNow\\(\\)`));
        // The pay button: off while held.
        const at = src.indexOf(`data-testid="${button}"`);
        expect(at, 'its button').toBeGreaterThan(-1);
        const tag = src.slice(src.lastIndexOf('<button', at), src.indexOf('>', src.indexOf('disabled=', at)) + 1);
        if (button === 'gift-confirm') {
            expect(tag).toContain('disabled={off}');
            expect(src).toMatch(/const off = sending \|\| payHold\.held \|\|/);
        } else if (button === 'send-confirm') {
            // Named, so the sentence under the button can read the same condition.
            expect(tag).toContain('disabled={sendOff}');
            expect(src).toMatch(/const sendOff = sending \|\| payHold\.held \|\|/);
        } else {
            expect(tag).toMatch(new RegExp(`disabled=\\{[^}]*${hold}\\.held`));
        }
        // And the held lines are drawn from the hold.
        expect(src).toContain(`<PaymentHeld phase={${hold}.phase} onCheckAgain={${hold}.checkAgain}`);
        // A Send or a pledge (review of #3477, TreasuryDetailPage.tsx:598): before its press takes the rows the form was
        // handed, every row of the member's from before it is known, or read now and paid only once the node answers (core
        // FormRows); its answer's row is kept, and the hold's read is a read of the member's own rows. The form reads them as
        // it opens: the Wallet through its list read, a project's page once its pledge form shows.
        if (fn === 'sendTransfer' || fn === 'treasuryPledge') {
            const press = src.slice(refuse, call);
            const known = press.indexOf(`!${hold}.rowsKnown() && !(await ${hold}.readOwnRows(() => getTransactions(`);
            expect(known, 'the press reads the rows first when they aren\'t known').toBeGreaterThan(-1);
            expect(press.indexOf(`${hold}.seenNow()`), 'before it takes the rows seen').toBeGreaterThan(known);
            expect(press.slice(known)).toContain('t(HOLD_WORDS.notRead)');
            expect(src.slice(call, caught)).toContain(`${hold}.answered(`);
            expect(catchBlock).toContain(`${hold}.readOwnRows(() => getTransactions(`);
            if (fn === 'sendTransfer') {
                expect(src).toMatch(/const ownRows = ownRowsReading\(\);\s*try \{\s*const \[bal, txn, mem, gift\] = await Promise\.all\(/);
                expect(src).toContain('ownRows(txn);');
            } else {
                expect(src).toMatch(/if \(!pledgeFormShows \|\| !pledgerKey \|\| pledgerRowsKnown\(\)\) return;\s*void readPledgerRows\(\(\) => getTransactions\(pledgerKey, 20\)\);/);
            }
        }
    });
});

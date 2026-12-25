/**
 * A write that moves Beans or credit line and carries no payment id never answers a lost answer with "try again" (deciding
 * review of #3465, blocking): the Wallet's Send (`/api/ledger/transfer`) and Credit line gift, a pledge to an enterprise or
 * project, a sweep to the Commons. Sent twice, each pays twice, so its lost answer says core's PAY_UNANSWERED ("…may have
 * gone through. Check your Ledger before you pay again."); every other screen keeps the plain no-answer line.
 * - each way such a write ends → what it says (components/signed-request-lines.ts paymentFailedWords);
 * - every screen that calls one of those writes words its catch through paymentFailedWords (read from source), and a
 *   screen that starts calling one shows up here.
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { PAY_UNANSWERED, busyError, pseudoLocalise, setLanguage } from '@beanpool/core';
import { NO_ANSWER_WORDS, PAY_UNANSWERED_WORDS, paymentAnswerLost, paymentFailedWords, signedRequestWords } from '../../components/signed-request-lines';

const ROOT = path.resolve(__dirname, '../..');
const source = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const FALLBACK = 'Transfer failed';

afterEach(() => setLanguage('en'));

/** What _signedRequest throws for an answer that isn't ok: the status, and whether the node said it in its own JSON. */
const answered = (status: number, words: string) => Object.assign(new Error(words), { status, nodeAnswered: true });
const page = (status: number) => Object.assign(new Error(`Server returned ${status}`), { status, nodeAnswered: false });

describe('a write that moves Beans with no payment id: each way it ends, and what it says', () => {
    // [how it ended, what was thrown, whether the answer was lost (it may have paid)]
    const rows: Array<[string, unknown, boolean]> = [
        ["React Native's no answer (the connection dropped, maybe after the node took it)", new Error('Network request failed'), true],
        ["React Native's timeout", new Error('Network request timed out'), true],
        ["an abort's", new Error('Aborted'), true],
        ["a browser's", new TypeError('Failed to fetch'), true],
        ["db.ts's 12 s deadline (readWithDeadline's READ_GAVE_UP_TEXT)", new Error('Could not reach the node.'), true],
        ["_signedRequest's send that failed without a reason", new Error('Network request failed. You must be connected to a node.'), true],
        ["a gateway's 502 page in the node's place", page(502), true],
        ["a tunnel's 524 page", page(524), true],
        ["the node failing part way, in its own words (a 500)", answered(500, 'Internal server error'), true],
        ["a 2xx whose body was not the node's JSON (its parse threw)", new SyntaxError('JSON Parse error: Unexpected character: <'), true],
        ["the node's refusal, in its words: nothing was paid", answered(400, 'You can only send to an active member.'), false],
        ['a refusal with no body: nothing was paid', page(403), false],
        ["a busy network's 429 page: turned away before the node, nothing was paid", busyError(null), false],
        ['no community set: nothing was sent', new Error('You are off-grid. Please connect to a BeanPool Node to perform this action.'), false],
        ['a throw with no words at all', {}, false],
    ];

    for (const [how, thrown, lost] of rows) {
        it(`${how} → ${lost ? 'it may have gone through: check the Ledger' : 'its own words'}`, () => {
            expect(paymentAnswerLost(thrown)).toBe(lost);
            const said = paymentFailedWords(thrown, FALLBACK);
            const message = (thrown as { message?: string }).message;
            if (lost) {
                expect(said).toBe(PAY_UNANSWERED);
                // Never the plain line, whose "try again" would send the payment a second time.
                expect(said).not.toBe(NO_ANSWER_WORDS.line);
                expect(said.toLowerCase()).not.toContain('try again');
            } else {
                expect(said).toBe(message ? signedRequestWords(message) : FALLBACK);
            }
        });
    }

    it("the node's refusal is shown exactly as it said it", () => {
        expect(paymentFailedWords(answered(400, 'You can only send to an active member.'), FALLBACK)).toBe('You can only send to an active member.');
    });

    it("the sentence is core's PAY_UNANSWERED word for word, and comes through t() (bracketed in the pseudo-locale)", () => {
        expect(PAY_UNANSWERED_WORDS.line).toBe(PAY_UNANSWERED);
        setLanguage('xx');
        expect(paymentFailedWords(new Error('Network request failed'), FALLBACK)).toBe(pseudoLocalise(PAY_UNANSWERED));
    });

    it('every other screen keeps the plain no-answer line (signedRequestWords is unchanged)', () => {
        expect(signedRequestWords('Network request failed')).toBe(NO_ANSWER_WORDS.line);
    });
});

describe('every screen that calls a write that moves Beans with no payment id words its catch through paymentFailedWords', () => {
    /** db.ts's and credit-gift.ts's writes that carry an amount and no payment id (a retry of one is a second payment). */
    const MONEY_WRITES = ['sendTransfer', 'giveCreditLine', 'treasuryPledge', 'treasurySweep', 'treasuryPledgeBacking', 'treasuryRelease'];
    const DIRS = ['app', 'components', 'utils', 'services', 'tools'];
    const files = (dir: string): string[] => {
        const at = path.join(ROOT, dir);
        if (!fs.existsSync(at)) return [];
        return fs.readdirSync(at, { withFileTypes: true }).flatMap((d) => {
            const rel = path.join(dir, d.name);
            if (d.isDirectory()) return d.name === '__tests__' || d.name === 'node_modules' ? [] : files(rel);
            return /\.tsx?$/.test(d.name) ? [rel] : [];
        });
    };
    const callers = DIRS.flatMap(files).flatMap((rel) => {
        const src = source(rel);
        return MONEY_WRITES.filter((fn) => new RegExp(`\\bawait ${fn}\\(`).test(src)).map((fn) => `${rel.split(path.sep).join('/')} ${fn}`);
    }).sort();

    // The table: each screen and the write it calls. A new caller fails the first test until it is added here and worded.
    const TABLE: Array<[string, string]> = [
        ['app/(tabs)/ledger.tsx', 'giveCreditLine'],
        ['app/(tabs)/ledger.tsx', 'sendTransfer'],
        ['app/treasury-detail.tsx', 'treasuryPledge'],
        ['app/treasury-manage.tsx', 'treasurySweep'],
    ];

    it('the screens that call one are exactly these', () => {
        expect(callers).toEqual(TABLE.map(([file, fn]) => `${file} ${fn}`).sort());
    });

    it.each(TABLE)('%s: %s says a lost answer may have paid, never "try again"', (file, fn) => {
        const src = source(file);
        const at = src.indexOf(`await ${fn}(`);
        const caught = src.indexOf('} catch', at);
        const done = src.indexOf('} finally', caught);
        expect(caught, 'its catch').toBeGreaterThan(at);
        expect(done, 'its finally').toBeGreaterThan(caught);
        const catchBlock = src.slice(caught, done);
        expect(catchBlock).toMatch(/paymentFailedWords\(e, t\('[^']+'\)\)/);
        expect(catchBlock).not.toContain('signedRequestWords(');
    });
});

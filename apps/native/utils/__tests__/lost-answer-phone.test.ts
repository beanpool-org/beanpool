/**
 * The phone's lost answers that are not payments say core's LOST_ANSWER_WORDS, the web's words (lane lost-answer-web): an
 * invite's redeem (utils/db.ts REDEEM_NO_ANSWER) and a friend's removal (removeFriendOnNode). The node may have taken each
 * before its answer was lost, so neither says "unreachable" or "still your friend"; a repeat of each is harmless, so trying
 * again finds out. db.ts writes REDEEM_NO_ANSWER out (test stand-ins read its string constants from source), so this holds
 * it to core's word for word; both come through t() where shown.
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { LOST_ANSWER_WORDS, pseudoLocalise, setLanguage } from '@beanpool/core';
import { signedRequestWords, writeAnswerLost, paymentAnswerLost } from '../../components/signed-request-lines';
import { welcomeLineWords } from '../../components/welcome/welcome-lines';

const db = fs.readFileSync(path.resolve(__dirname, '../db.ts'), 'utf8');

afterEach(() => setLanguage('en'));

describe("the phone's lost answers that are not payments", () => {
    it("db.ts's REDEEM_NO_ANSWER is core's join sentence, word for word", () => {
        const written = /^export const REDEEM_NO_ANSWER = '([^']+)';$/m.exec(db)?.[1];
        expect(written).toBe(LOST_ANSWER_WORDS.join);
    });

    it('a lost redeem comes through t() on every screen that words it (welcomeLineWords)', () => {
        setLanguage('xx');
        expect(welcomeLineWords(LOST_ANSWER_WORDS.join)).toBe(pseudoLocalise(LOST_ANSWER_WORDS.join));
    });

    it("removeFriendOnNode throws core's removal sentence for a lost answer, and the screens word it (signedRequestWords)", () => {
        const body = db.slice(db.indexOf('export async function removeFriendOnNode('), db.indexOf('async function _syncFriendToServer('));
        expect(body).toMatch(/if \(writeAnswerLost\(e\)\) throw new Error\(LOST_ANSWER_WORDS\.friendRemoval\);/);
        setLanguage('xx');
        expect(signedRequestWords(LOST_ANSWER_WORDS.friendRemoval)).toBe(pseudoLocalise(LOST_ANSWER_WORDS.friendRemoval));
    });

    it("one rule for every write's lost answer: a payment's is the same", () => {
        for (const e of [new Error('Network request failed'), { status: 502 }, { status: 500 }, new SyntaxError('x'), { status: 400 }, {}]) {
            expect(writeAnswerLost(e)).toBe(paymentAnswerLost(e));
        }
    });
});

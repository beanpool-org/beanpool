/**
 * The phone's lost answers that are not payments say core's LOST_ANSWER_WORDS, the web's words (lane lost-answer-web): an
 * invite's redeem (utils/db.ts REDEEM_NO_ANSWER) and a friend's removal (removeFriendOnNode). The node may have taken each
 * before its answer was lost, so neither says "unreachable" or "still your friend"; a repeat of each is harmless, so trying
 * again finds out. db.ts writes REDEEM_NO_ANSWER out (test stand-ins read its string constants from source), so this holds
 * it to core's word for word; both come through t() where shown.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { busyError, LOST_ANSWER_WORDS, pseudoLocalise, setLanguage } from '@beanpool/core';
import { failedTitle, NO_ANSWER_WORDS, PAY_UNANSWERED_WORDS, signedRequestWords, writeAnswerLost, paymentAnswerLost } from '../../components/signed-request-lines';
import { welcomeLineWords } from '../../components/welcome/welcome-lines';

// The web's rule itself (apps/pwa/src/lib/lost-answer.ts), compared with the phone's below. Its payment words come from the
// web's lib/debts.ts, which loads the web's whole api.ts; the rule never reads them, so they are stood in for here.
vi.mock('../../../pwa/src/lib/debts', () => ({ PAY_WORDS: { unanswered: 'paid?', unansweredRetry: 'paid? retry', refusedUnsaid: 'refused' } }));
// By importActual, whose path the type check does not follow: an import here put the web's api.ts and its 24 word lists into
// the phone's `tsc`, which then ran out of memory (web-words-stay-out.test.ts).
const { writeAnswerLost: webWriteAnswerLost } = await vi.importActual<{ writeAnswerLost(e: unknown): boolean }>('../../../pwa/src/lib/lost-answer');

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
});

/** Who makes a shape: both apps' fetch layers, or only one (the other's code never throws it for a write). */
type MadeBy = 'both' | 'phone only' | 'web only';
const named = (name: string, message: string) => Object.assign(new Error(message), { name });
const status = (code: number, message: string, extra: Record<string, unknown> = {}) => Object.assign(new Error(message), { status: code }, extra);

// [how a write ended, what was thrown, the phone's verdict (lost: the node may have done it), the web's, who makes it]
const SHAPES: Array<[string, unknown, boolean, boolean, MadeBy]> = [
    ["React Native's no answer (the connection dropped, maybe after the node took it)", new TypeError('Network request failed'), true, true, 'both'],
    ["React Native's no answer in time", new TypeError('Network request timed out'), true, true, 'both'],
    ["Chrome's no answer", new TypeError('Failed to fetch'), true, true, 'both'],
    ["Safari's", new TypeError('Load failed'), true, true, 'both'],
    ["Firefox's", new TypeError('NetworkError when attempting to fetch resource.'), true, true, 'both'],
    ['an abort (a deadline stopped it)', named('AbortError', 'Aborted'), true, true, 'both'],
    ["a browser's abort", named('AbortError', 'The operation was aborted.'), true, true, 'both'],
    ["a 2xx whose body was not the node's JSON (its parse threw)", new SyntaxError('JSON Parse error: Unexpected character: <'), true, true, 'both'],
    ['a status of 0 (no answer the platform could read)', status(0, ''), true, true, 'both'],
    ["a gateway's 502 page in the node's place", status(502, 'Bad Gateway', { unsaid: true }), true, true, 'both'],
    ["a tunnel's 530 page", status(530, '', { unsaid: true }), true, true, 'both'],
    ['the node failing part way, in its own words (a 500)', status(500, 'Internal server error'), true, true, 'both'],
    ["the node's refusal, in its words: nothing was done", status(400, 'You can only send to an active member.'), false, false, 'both'],
    ["a proxy's 403 page: turned away, nothing was done", status(403, 'Forbidden', { unsaid: true }), false, false, 'both'],
    ["a busy network's 429: turned away before the node", busyError(null), false, false, 'both'],
    ["the node's words with no status", new Error('This invite has expired.'), false, false, 'both'],
    ['a throw with no words at all', {}, false, false, 'both'],
    ['nothing thrown', undefined, false, false, 'both'],
    // The phone's own sentences for no answer (utils/db.ts): a read's deadline, and _signedRequest's for a send that failed
    // without a reason. The web's request never throws them: its no answer comes as one of the shapes above.
    ["db.ts's deadline", new Error('Could not reach the node.'), true, false, 'phone only'],
    ["_signedRequest's no answer", new Error('Network request failed. You must be connected to a node.'), true, false, 'phone only'],
    // The web's own: lib/no-answer.ts's mark, a deadline by AbortSignal.timeout, and Chrome's body cut off part way. The
    // phone's db.ts never marks `offline` nor times a write out that way, and React Native says a cut body as one of the above.
    ["lib/no-answer.ts's no answer", Object.assign(new Error('x'), { offline: true }), false, true, 'web only'],
    ['a deadline by AbortSignal.timeout', named('TimeoutError', 'signal timed out'), false, true, 'web only'],
    ["Chrome's body cut off part way", new TypeError('network error'), false, true, 'web only'],
];

describe("one rule for a write's lost answer on both apps (the web's lib/lost-answer.ts, the phone's signed-request-lines.ts)", () => {
    it.each(SHAPES)('%s → phone %s, web %s (%s)', (_how, thrown, phone, web, madeBy) => {
        expect(writeAnswerLost(thrown)).toBe(phone);
        // A payment with no id reads its lost answer by the same rule (paymentFailedWords).
        expect(paymentAnswerLost(thrown)).toBe(phone);
        expect(webWriteAnswerLost(thrown)).toBe(web);
        // A shape both apps make is read the same way on both: the comparison itself.
        if (madeBy === 'both') expect(writeAnswerLost(thrown)).toBe(webWriteAnswerLost(thrown));
    });

    it('the shapes both apps make cover each way a write ends: no answer, a cut answer, a gateway, a 5xx, a refusal, busy', () => {
        const both = SHAPES.filter(([, , , , madeBy]) => madeBy === 'both');
        expect(both.filter(([, , lost]) => lost).length).toBeGreaterThanOrEqual(10);
        expect(both.filter(([, , lost]) => !lost).length).toBeGreaterThanOrEqual(5);
    });
});

// The phone's alerts that show a failed write's line under a title, where the line can be a lost answer's.
const LOST_LINES: Array<[string, string]> = [
    ["a friend's removal", LOST_ANSWER_WORDS.friendRemoval],
    ["an invite's redeem", LOST_ANSWER_WORDS.join],
    ['a payment with no id (Send, a pledge, a sweep)', PAY_UNANSWERED_WORDS.line],
];
const OTHER_LINES: string[] = [
    'Couldn’t reach your community, so they are still your friend. Check your connection and try again.',
    'That did not go through, so they are still your friend. Please try again.',
    NO_ANSWER_WORDS.line,
    'Relay Node Offline: The selected community node is currently unreachable.',
    'This invite has expired.',
    'Could not complete pledge.',
];
const FAILED_TITLES = ['Not removed', 'Redemption Failed', "Couldn't join", 'Pledge Failed', 'Sweep failed'];

describe("an alert's title over a lost answer's line claims no outcome (failedTitle)", () => {
    it.each(['en', 'xx'] as const)('in %s: "No answer" over every lost line, whatever the failure\'s title; any other line keeps it', (lang) => {
        setLanguage(lang);
        const say = (s: string) => (lang === 'xx' ? pseudoLocalise(s) : s);
        for (const [what, line] of LOST_LINES) {
            for (const title of FAILED_TITLES) expect(failedTitle(say(line), say(title)), `${what} under ${title}`).toBe(say('No answer'));
        }
        for (const line of OTHER_LINES) {
            for (const title of FAILED_TITLES) expect(failedTitle(say(line), say(title)), line).toBe(say(title));
        }
    });
});

const APP = path.resolve(__dirname, '../..');
const read = (rel: string) => fs.readFileSync(path.join(APP, rel), 'utf8');
const titleCall = (title: string) => (title.includes("'") ? `t("${title}")` : `t('${title}')`);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// [file, the failure's title, how many alerts]: every phone alert whose line can be a lost answer's.
const TITLED: Array<[string, string, number]> = [
    ['components/friend-remove-ask.ts', 'Not removed', 1],
    ['app/_layout.tsx', 'Redemption Failed', 2],
    ['app/(tabs)/people.tsx', 'Redemption Failed', 1],
    ['app/(tabs)/settings.tsx', 'Redemption Failed', 1],
    ['app/find-community.tsx', "Couldn't join", 1],
    ['app/community-card.tsx', "Couldn't join", 1],
    // The pledge's refusal or lost answer, and its press whose read of the member's rows got no answer (nothing sent).
    ['app/treasury-detail.tsx', 'Pledge Failed', 2],
    ['app/treasury-manage.tsx', 'Sweep failed', 1],
];
// Alerts that show one of these lines' helpers but never a lost answer, and screens that show a lost line with no title.
const NEVER_LOST: Array<[string, string, string]> = [
    ['app/welcome.tsx', 'Invite not used', 'an address refused before anything is sent (UnsafeNodeAddressError)'],
    ['components/RecoveryKitButtons.tsx', 'Recovery kit', 'a fixed line of its own, no write'],
];
const UNTITLED: Array<[string, string]> = [
    ['app/(tabs)/ledger.tsx', "Send's line shows in the form's own box, under no title"],
    ['components/signed-request-lines.ts', 'where paymentFailedWords is written'],
];

function sources(dir: string): string[] {
    return fs.readdirSync(path.join(APP, dir), { withFileTypes: true }).flatMap((d) => {
        const rel = `${dir}/${d.name}`;
        if (d.isDirectory()) return d.name === '__tests__' ? [] : sources(rel);
        return /\.tsx?$/.test(d.name) ? [rel] : [];
    });
}
const EVERY = [...sources('app'), ...sources('components')];

describe('every phone alert over a line that can be a lost answer\'s titles it through failedTitle (read from source)', () => {
    it.each(TITLED)('%s: "%s" ×%i, only through failedTitle', (file, title, n) => {
        const src = read(file);
        const through = src.match(new RegExp(`failedTitle\\(\\w+, ${escape(titleCall(title))}\\)`, 'g')) ?? [];
        expect(through.length).toBe(n);
        expect(src).not.toContain(`Alert.alert(${titleCall(title)}`);
    });

    it('an alert that hands a removal, redeem or payment line straight in, with its own title, is placed here', () => {
        const unplaced: string[] = [];
        for (const file of EVERY) {
            read(file).split('\n').forEach((line, i) => {
                if (!line.includes('Alert.alert(') || !/\b(welcomeLineWords|paymentFailedWords|friendNotRemovedWords)\(/.test(line)) return;
                if (line.includes('failedTitle(')) return;
                if (NEVER_LOST.some(([f, title]) => f === file && line.includes(`Alert.alert(${titleCall(title)}`))) return;
                unplaced.push(`${file}:${i + 1}`);
            });
        }
        expect(unplaced).toEqual([]);
    });

    it('a screen that words a payment or a removal is titled through failedTitle, or shows the line with no title', () => {
        const callers = EVERY.filter((file) => /\b(paymentFailedWords|friendNotRemovedWords)\(/.test(read(file))).sort();
        const placed = [...TITLED.map(([f]) => f), ...UNTITLED.map(([f]) => f)];
        expect(callers.filter((f) => !placed.includes(f))).toEqual([]);
    });
});

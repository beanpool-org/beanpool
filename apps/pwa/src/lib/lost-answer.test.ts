/**
 * Every web write that moves value or changes who is in or connected, and what it says when its answer is lost (lane
 * lost-answer-web, after #3465 gave the phone core's PAY_UNANSWERED rule). The node may have done a write whose answer was
 * lost, so its words never say nothing happened, never show the browser's own ("Failed to fetch", "Bad Gateway"), and for
 * a write whose repeat would do it twice (a payment with no id) never say "try again". The phone's twin:
 * apps/native/utils/__tests__/payment-lost-answer.test.ts.
 * - each way a web write ends → what lib/lost-answer.ts says (a payment, a friend's removal, an invite's redeem);
 * - each screen this slice words reads its catch through those (read from source), and a screen that starts calling one of
 *   those writes shows up here;
 * - the ledger: every write in src/lib, placed as worded here, said in its own words already (with its own tests), owed
 *   (a later slice), without a caller, or outside the class. A new write fails until it is placed.
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { LOST_ANSWER_WORDS, PAY_UNANSWERED, busyError, pseudoLocalise, setLanguage } from '@beanpool/core';
import { failedAwayWords, FRIEND_REMOVAL_WORDS, friendNotRemovedWords, joinLostWords, paymentFailedWords, writeAnswerLost } from './lost-answer';
import { PAY_WORDS } from './debts';
import { NodeTooOldError } from './node-version-gate';

const SRC = path.resolve(__dirname, '..');
const source = (rel: string) => fs.readFileSync(path.join(SRC, rel), 'utf8');
const FALLBACK = 'Transfer failed';

afterEach(() => setLanguage('en'));

/** What api.ts refusalError throws: the node's JSON words with its status, or a page's status text with `unsaid`. */
const answered = (status: number, words: string) => Object.assign(new Error(words), { status });
const page = (status: number, words: string) => Object.assign(new Error(words), { status, unsaid: true });
const abort = () => Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });

// [how it ended, what api.ts `request` threw, whether the answer was lost (the node may have done it)]
const ENDINGS: Array<[string, unknown, boolean]> = [
    ["Chrome's no answer (the connection dropped, maybe after the node took it)", new TypeError('Failed to fetch'), true],
    ["Safari's", new TypeError('Load failed'), true],
    ["Firefox's", new TypeError('NetworkError when attempting to fetch resource.'), true],
    ['a body cut off part way', new TypeError('network error'), true],
    ["a 2xx whose body was not the node's JSON (its parse threw)", new SyntaxError('Unexpected token < in JSON at position 0'), true],
    ['an abort', abort(), true],
    ["lib/no-answer.ts's no answer", Object.assign(new Error('x'), { offline: true }), true],
    ["a proxy's 502 page in the node's place", page(502, 'Bad Gateway'), true],
    ["a tunnel's 524 page", page(524, ''), true],
    ['the node failing part way, in its own words (a 500)', answered(500, 'Internal server error'), true],
    ["the node's refusal, in its words: nothing was done", answered(400, 'You can only send to an active member.'), false],
    ["a proxy's 403 page: turned away, nothing was done", page(403, 'Forbidden'), false],
    ["a busy network's 429: turned away before the node", Object.assign(busyError(null), { unsaid: true }), false],
    ['the version gate refused before anything was sent', new NodeTooOldError('1.0.0'), false],
    ['a throw with no words at all', {}, false],
];

describe('a web write: each way it ends, and whether its answer was lost', () => {
    it.each(ENDINGS)('%s → lost %s', (_how, thrown, lost) => {
        expect(writeAnswerLost(thrown)).toBe(lost);
    });
});

describe('a payment with no id (Send, Credit line gift, a pledge, a sweep): what each ending says', () => {
    it.each(ENDINGS)('%s', (_how, thrown, lost) => {
        const said = paymentFailedWords(thrown, FALLBACK);
        if (lost) {
            expect(said).toBe(PAY_UNANSWERED);
            // Never "try again": a second Send pays twice.
            expect(said.toLowerCase()).not.toContain('try again');
            expect(said).not.toMatch(/fetch|gateway|network/i);
            return;
        }
        const e = thrown as { message?: string; unsaid?: boolean; code?: string };
        if (e.unsaid && e.code !== 'busy') expect(said).toBe(PAY_WORDS.refusedUnsaid);
        else expect(said).toBe(e.message ? e.message : FALLBACK);
    });

    it("the sentence is core's PAY_UNANSWERED (the phone's), and comes through t() (bracketed in the pseudo-locale)", () => {
        expect(PAY_WORDS.unanswered).toBe(PAY_UNANSWERED);
        setLanguage('xx');
        expect(paymentFailedWords(new TypeError('Failed to fetch'), FALLBACK)).toBe(pseudoLocalise(PAY_UNANSWERED));
    });
});

describe("a friend's removal: what each ending says (a second removal is harmless, so Remove again finds out)", () => {
    it.each(ENDINGS)('%s', (_how, thrown, lost) => {
        const said = friendNotRemovedWords(thrown);
        if (lost) {
            expect(said).toBe(LOST_ANSWER_WORDS.friendRemoval);
            expect(said).not.toContain('still your friend');
            return;
        }
        const e = thrown as { message?: string; unsaid?: boolean; code?: string };
        expect(said).toBe(e.message && (!e.unsaid || e.code === 'busy') ? e.message : FRIEND_REMOVAL_WORDS.notRemoved);
    });

    it("an invite's redeem whose answer was lost: core's words, through t()", () => {
        expect(joinLostWords()).toBe(LOST_ANSWER_WORDS.join);
        setLanguage('xx');
        expect(friendNotRemovedWords(new TypeError('Failed to fetch'))).toBe(pseudoLocalise(LOST_ANSWER_WORDS.friendRemoval));
        expect(joinLostWords()).toBe(pseudoLocalise(LOST_ANSWER_WORDS.join));
    });
});

describe('a post, or an event\'s edit, that failed after its form was left: what each ending says', () => {
    it.each(ENDINGS)('%s', (_how, thrown, lost) => {
        const said = failedAwayWords(thrown, 'Failed to create poll.');
        const e = thrown as { message?: string; unsaid?: boolean; code?: string };
        const why = !lost && e.message && (!e.unsaid || e.code === 'busy') ? e.message : null;
        expect(said).toBe(why ? `Failed to create poll.\n\n${why}` : 'Failed to create poll.');
        expect(said).not.toMatch(/fetch|gateway|<!DOCTYPE/i);
    });
});

/** Every .ts/.tsx under src outside tests, as a path from src. */
function sourceFiles(dir = ''): string[] {
    return fs.readdirSync(path.join(SRC, dir), { withFileTypes: true }).flatMap((d) => {
        const rel = path.join(dir, d.name);
        if (d.isDirectory()) return d.name === '__tests__' ? [] : sourceFiles(rel);
        return /\.tsx?$/.test(d.name) && !/\.test\.tsx?$|test-support|\.d\.ts$/.test(d.name) ? [rel.split(path.sep).join('/')] : [];
    });
}

describe('each screen this slice words reads its catch through lib/lost-answer.ts', () => {
    // [screen, the write it awaits, the words its catch must use, where its catch ends]
    const TABLE: Array<[string, string, string, string]> = [
        ['pages/LedgerPage.tsx', 'sendTransfer', 'paymentFailedWords(e, ', 'return;'],
        ['pages/LedgerPage.tsx', 'giveCreditLine', 'paymentFailedWords(e, ', 'return;'],
        ['pages/TreasuryDetailPage.tsx', 'treasuryPledge', 'paymentFailedWords(err, ', '} finally'],
        ['pages/TreasuryDetailPage.tsx', 'treasurySweep', 'paymentFailedWords(e, ', '} finally'],
        ['pages/PeoplePage.tsx', 'removeFriendApi', 'friendNotRemovedWords(e)', 'return;'],
        ['pages/SettingsPage.tsx', 'removeFriendApi', 'friendNotRemovedWords(e)', '} finally'],
        // The invite join's first redeem (step 1); a lost answer, for a yes to a request or for any invite.
        ['pages/WelcomePage.tsx', 'redeemInvite', 'joinLostWords()', 'taken = true;'],
        // An event's edit: saved or not, neither is claimed.
        ['pages/MapPage.tsx', 'updateMarketplacePost', 't(LOST_ANSWER_WORDS.eventEdit)', 'if (!left()) setPosting(false);'],
    ];
    /** The writes worded here: a new screen that awaits one fails the first test until it is added above and worded. */
    const WORDED = ['sendTransfer', 'giveCreditLine', 'treasuryPledge', 'treasurySweep', 'removeFriendApi'];

    it('the screens that call one are exactly these', () => {
        const callers = sourceFiles().flatMap((rel) => {
            const src = source(rel);
            return WORDED.filter((fn) => new RegExp(`\\bawait ${fn}\\(`).test(src)).map((fn) => `${rel} ${fn}`);
        }).sort();
        expect(callers).toEqual(TABLE.filter(([, fn]) => WORDED.includes(fn)).map(([file, fn]) => `${file} ${fn}`).sort());
    });

    it.each(TABLE)('%s: %s says a lost answer in lib/lost-answer.ts\'s words', (file, fn, words, end) => {
        const src = source(file);
        const at = src.indexOf(`await ${fn}(`);
        const caught = src.indexOf('} catch', at);
        const done = src.indexOf(end, caught);
        expect(at, 'the await').toBeGreaterThan(-1);
        expect(caught, 'its catch').toBeGreaterThan(at);
        expect(done, 'where its catch ends').toBeGreaterThan(caught);
        const catchBlock = src.slice(caught, done);
        expect(catchBlock).toContain(words);
        // Never the error's own words as they came (the browser's "Failed to fetch"), nor the old "still your friend" or
        // "can't reach" for a removal or join that may have landed.
        expect(catchBlock).not.toMatch(/\be\.message \|\||err\.message \|\||e\?\.message \|\||e instanceof TypeError/);
        expect(catchBlock).not.toContain('Couldn’t reach your community, so they are still your friend');
    });
});

describe('the ledger: every web write in src/lib, placed', () => {
    /** Worded above. */
    const WORDED_HERE = ['sendTransfer', 'giveCreditLine', 'treasuryPledge', 'treasurySweep', 'removeFriendApi'];
    /** Already said in their own words, held by their own tests (core billLines, PAY_UNANSWERED_RETRY, payNowLostLine, takeUpLostLine). */
    const SAID = ['payBill', 'declineBill', 'withdrawBill', 'payTheCommons', 'payNowMarketplacePost', 'treasuryTakeUp',
        // MarketplacePage's takeUpFailedWords (core LOST_ANSWER_WORDS.takeUp), held by MarketplacePage.accept-lost.test.tsx.
        'acceptMarketplacePost', 'requestMarketplacePost'];
    /**
     * Moves value, or changes who is in or connected, and some caller still shows the browser's words or says nothing
     * happened when the answer was lost: the next slice (PR body, "What splits off"). Only ever shrinks.
     */
    const OWED = [
        // Value.
        'vouchForMember', 'raiseKnownFloor', 'setVoucherBudget', 'stopVoucher', 'makeVoucher', 'completeMarketplaceTransaction',
        'cancelMarketplaceTransaction', 'approveMarketplaceRequest',
        'rejectMarketplaceRequest', 'cancelMarketplaceRequest', 'treasuryApprove', 'treasuryReject', 'treasuryComplete',
        'stopStandingDeal', 'lowerStandingPeriod', 'answerStandingAsk', 'withdrawStandingAsk', 'commissionListing',
        'deleteCrowdfundProject', 'initiateWindUp', 'cancelWindUp', 'finaliseWindUp', 'requestToJoinEnterprise',
        'approveKeeperRequest', 'sendRemoteTransfer',
        // Who is in or connected (redeemInvite: WelcomePage's first redeem is worded above; its second and Settings' are owed).
        'addToBlockList', 'removeFromBlockList', 'clearBlockList', 'addFriendApi', 'joinGroup', 'removeGroupMember',
        'handOverGroupLead', 'approveGroupMember', 'setGroupMemberRole', 'inviteGroupMember', 'withdrawGroupInvitation',
        'proposeGroupSuccession', 'voteGroupSuccession', 'declineKeeperRequest', 'proposeEnterpriseSuccession',
        'objectToKeeperChange', 'removeEnterpriseKeeper', 'stepDownAsKeeper', 'voteEnterpriseSuccession', 'answerJoinRequest',
        'generateInvite', 'revokeInvite', 'decideMessageRequest', 'ignoreAllMessageRequests', 'rsvpEvent', 'letInToEvent',
        'registerMember', 'redeemInvite', 'redeemOfflineTicket',
    ];
    /** In the class, with no caller in the web app: a caller added later fails below until it is worded. */
    const NO_CALLER = ['treasuryPledgeBacking', 'treasuryRelease', 'deleteCommunityProject'];
    /** Writes that neither move value nor change who is in or connected (posts, chats, settings, reads by POST, …). */
    const OUTSIDE = [
    'addEnterpriseShopOffers', 'addMemberChannel', 'addOffersToMyShop', 'answerJurySeat', 'approveLearnDraft',
    'askForMore', 'askWebRekey', 'buildUnlockRequest', 'cancelPairingApi', 'cancelRecoveryCollection',
    'castDecisionVote', 'changeEnterpriseFace', 'changeEnterpriseShop', 'changeMyShop', 'clearAllBellNotices',
    'clearEnterpriseLocation', 'clearLearnOutdated', 'closeForumTopic', 'closeMyShop', 'closePoll', 'confirmLearnPage',
    'confirmPairingApi', 'createConversationApi', 'createDecision', 'createEnterprise', 'createGroup',
    'createMarketplacePost', 'declineLearnDraft', 'deleteFormerContacts', 'deleteGroupPost', 'deleteMemberChannel',
    'deleteMessageApi', 'deletePulseItem', 'dismissPulseNudge', 'editLearnPage', 'editMessageApi', 'featureOffer',
    'followForumTopic', 'getMemberChannels', 'getMyActiveRecoveryCollections', 'getPulseNudges', 'getSignInRecovery',
    'getSignInsToRefresh', 'getTrustProfile', 'initPairingApi', 'initPairingToPhoneApi', 'letGoOfWebPushAt',
    'linkForumThing', 'makePeekLink', 'markBellNoticesSeen', 'markConversationReadApi', 'markForumTold',
    'markLearnHelped', 'markLearnOutdated', 'markNoticesSeen', 'muteChatApi', 'mutePulseItem', 'noFirstLook',
    'okFirstLook', 'pauseEnterprise', 'pauseMarketplacePost', 'pinMarketplacePost', 'postEnterpriseThreadMessage',
    'postEventChatMessage', 'previewPulsePost', 'proposeEnterpriseDecision', 'proposeGroupDecision', 'publishLearn',
    'purgeAccountApi', 'readForumTopic', 'recordOnboardingEvent', 'removeEnterpriseThreadMessage',
    'removeEventChatMessage', 'removeForumPost', 'removeGroupChatMessage', 'removeMarketplacePost',
    'removePollOtherAnswer', 'removeSignInCopy', 'replyInForum', 'replyToRemovalCase', 'reportAbuse', 'reportBill',
    'reportDmLineApi', 'reportForumPost', 'reportPollOtherAnswer', 'reportRemovalCase', 'resumeEnterprise',
    'resumeMarketplacePost', 'runLockOpenCheck', 'saveHomePreferences', 'sendMessageApi', 'sendOwnerWordsAttestation',
    'sendSignedAt', 'sendToPhoneApi', 'senderForKey', 'setCircleStarting', 'setEnterpriseLocation',
    'setEventDateCancelled', 'setEventReminder', 'setHolidayModeApi', 'setProfilePrivacy', 'startForumTopic',
    'stopEveryRecoveryCollection', 'stopEveryTellMeAtHome', 'stopPeekShare', 'stopTakingQuestions',
    'stopTellingMeAtHome', 'submitPricingReportApi', 'submitPulsePost', 'submitRating', 'suggestLearn',
    'suggestLearnFix', 'toggleMessageReactionApi', 'treasuryPostEvent', 'treasuryPostNeed', 'treasuryPostOffer',
    'unpinMarketplacePost', 'updateGroup', 'updateMarketplacePost', 'updateMemberChannel', 'updateMemberProfile',
    'updateNotificationPreferences', 'voteEnterpriseDecision', 'voteGroupDecision', 'votePoll', 'watchPlace',
    'webCommunityCopyStatus', 'webRemoveCommunityCopy', 'webTurnOnCommunityCopy', 'withdrawFirstLook',
    'withdrawLearnDraft',
    ];

    /** The exported functions in src/lib that send a write (POST, PUT, PATCH, DELETE), read from source. */
    function writesInLib(): string[] {
        const found = new Set<string>();
        for (const name of fs.readdirSync(path.join(SRC, 'lib'))) {
            if (!/\.ts$/.test(name) || /\.test\.ts$|\.d\.ts$|test-support/.test(name)) continue;
            const src = source(`lib/${name}`);
            const starts = [...src.matchAll(/^export (?:async )?function (\w+)/gm)];
            for (const m of starts) {
                const from = m.index! + m[0].length;
                const rest = src.slice(from);
                const next = /^(?:export |function |async function |const |\/\*\*)/m.exec(rest);
                const body = rest.slice(0, next ? next.index : rest.length);
                const write = /(request|signedFetch|signedFetchWithKey|sendSignedAt|redeemRequest|post)\s*(<[^>]*>)?\(\s*(cancelled \? )?['"](POST|PUT|PATCH|DELETE)['"]/.test(body)
                    || /method:\s*['"](POST|PUT|PATCH|DELETE)['"]/.test(body) || body.includes('redeemRequest(');
                if (write) found.add(m[1]);
            }
        }
        return [...found].sort();
    }

    it('every write is placed once', () => {
        const placed = [...WORDED_HERE, ...SAID, ...OWED, ...NO_CALLER, ...OUTSIDE];
        expect(new Set(placed).size, 'placed twice').toBe(placed.length);
        expect(writesInLib().filter((fn) => !placed.includes(fn)), 'a write in src/lib not placed in this ledger').toEqual([]);
        expect(placed.filter((fn) => !writesInLib().includes(fn)), 'placed but no longer a write in src/lib').toEqual([]);
    });

    it('the ones with no caller still have none', () => {
        const files = sourceFiles().filter((rel) => !rel.startsWith('lib/api.ts'));
        for (const fn of NO_CALLER) {
            expect(files.filter((rel) => new RegExp(`\\b${fn}\\(`).test(source(rel))), fn).toEqual([]);
        }
    });
});

/**
 * Bills: a request to pay, never a payment (scratch/fable-design/DESIGN-getting-paid-fable.md §4, slice B0; Marty took every
 * recommendation, 11 Nov 2026). Pure and universal: imported by both apps and the server.
 *
 * THE RULE. A bill goes from a member (or an enterprise, sent by one of its keepers) to one member: more than 0 and at most
 * 2,000 Beans, what it is for in the sender's words (3 to 80 characters), and, if wanted, one of the sender's own listings or
 * the standing deal between the two as what it is about. It NEVER pays itself: the payer taps Pay or Decline, or leaves it;
 * it waits 30 days from reaching them, then expires. The sender can withdraw it until it is paid.
 *  - Pay moves the Beans at once, in one ledger row, with the community's 1.5% out of what the sender receives.
 *  - It builds no credit line and is no deal: no deal row, no review, nothing for the trust curve.
 *  - A first bill is paid with Beans held: the payer's credit line opens to a bill only from someone they have finished a
 *    deal with (either way round) or have a standing deal running with (`creditOpen`).
 *  - Decline is quiet: the sender reads "not paid" until it expires. A bill to someone who blocked its sender is taken and
 *    never shown to them.
 *  - The app never reminds anyone of a bill: one push when it arrives from someone the payer knows, then only the row.
 * An enterprise sends bills and is paid; it pays none (v1). Where Beans are off there are no bills.
 */

import { t, tn } from './words.js';
import { feeOf, formatHundredths, isHundredths, parseHundredths, type Hundredths } from './hundredths.js';
import { BUSY_CODE, busyWords } from './busy-answer.js';
import { marketFeeRate, beansAmount } from './money-words.js';
import { standingChangeId } from './standing-deal.js';
import { blockCountLine } from './member-report.js';
import { offerLadder } from './credit-standing.js';
import { GIFT_WORDS, giftFactsOf, giftWaitingLine } from './gift-words.js';

/** Where a bill is (the node's `bills.state`). The sender reads a declined bill as `sent` until it expires. */
export type BillState = 'sent' | 'paid' | 'declined' | 'withdrawn' | 'expired';
export const BILL_STATES: readonly BillState[] = Object.freeze(['sent', 'paid', 'declined', 'withdrawn', 'expired']);

/** Every number the bill rules use (design §4.1, §4.4), for the node and both apps. */
export const BILL_RULES = Object.freeze({
    /** The most one bill asks for: 2,000 Beans, in whole hundredths. */
    maxAmount_c: 200_000,
    /** What it is for: 3 to 80 characters, after trimming. */
    whatForMin: 3,
    whatForMax: 80,
    /** It waits this long from reaching the payer, then expires. */
    waitDays: 30,
    /** Bills one sender sends in any 24 hours, and how many of them may go to people they never finished a deal with. */
    sentPerDay: 10,
    newPeoplePerDay: 3,
    /** An enterprise's day and its bills out are ten times a member's, as the money limits are. */
    enterpriseTimes: 10,
    /** Bills one sender has out to one person, not paid (declined ones included), in any 30 days. */
    unpaidToOnePer30Days: 3,
    /** Bills one sender has out, not paid and not expired, at once. */
    unpaidOut: 20,
    /** Different members whose reports on one sender's bills fall within `reportWindowDays` hold that sender's bills. */
    reportersToHold: 3,
    reportWindowDays: 7,
});

/** The listing or standing deal a bill is about. */
export interface BillAbout { postId: string | null; postTitle: string | null; standingId: string | null }

/**
 * A bill as the node answers it to one of its sides (GET /api/bills). The sender's read never tells a declined bill from one
 * still waiting: both are `sent` until it expires. `known` and `creditOpen` are on the payer's read only.
 */
export interface BillView extends BillAbout {
    id: string;
    /** `to-pay`: the reader pays it. `sent`: the reader sent it, or keeps the enterprise that did. */
    role: 'to-pay' | 'sent';
    billerPublicKey: string;
    billerName: string;
    payerPublicKey: string;
    payerName: string;
    amount_c: Hundredths;
    whatFor: string;
    state: BillState;
    sentAt: string;
    expiresAt: string;
    paidAt: string | null;
    /** The payer has added, written to or traded with the sender (the message-request rule): amber, counted, pushed. */
    known?: boolean;
    /** The payer's credit line may pay it: they have finished a deal with the sender, or have a standing deal running. */
    creditOpen?: boolean;
    /** On the sender's read only: it went with an invite nobody has joined with yet and still waits, so it has no payer (slice B3). */
    awaitingJoin?: true;
}

/** A figure in the words: whole hundredths (formatHundredths). */
const n2 = (c: Hundredths) => formatHundredths(c);

/** What the sender receives of a bill once it is paid: the amount less the 1.5%, truncated once, as the ledger does. */
export function billNetOf(amount_c: Hundredths): Hundredths {
    return isHundredths(amount_c) && amount_c > 0 ? amount_c - feeOf(amount_c) : 0;
}

/** Whether an amount is one a bill may ask for: whole hundredths, more than 0, at most 2,000 Beans. */
export function isBillAmount(amount_c: unknown): amount_c is Hundredths {
    return isHundredths(amount_c) && amount_c > 0 && amount_c <= BILL_RULES.maxAmount_c;
}

/** What it is for, trimmed, when it is 3 to 80 characters (each character as a person counts it), else null. */
export function billWhatForOf(text: unknown): string | null {
    if (typeof text !== 'string') return null;
    const trimmed = text.replace(/\s+/g, ' ').trim();
    const length = [...trimmed].length;
    return length >= BILL_RULES.whatForMin && length <= BILL_RULES.whatForMax ? trimmed : null;
}

/**
 * Every sentence a member reads about a bill, in both apps and the node's notices (design §4). Amounts are hundredths
 * (formatted here); names, what it is for, titles and dates come formatted. No sentence for the sender carries the payer's
 * balance, or says why a bill isn't paid.
 */
export const billLines = {
    // Sending (§4.2)
    sendEntry: () => t('Send a bill'),
    sendTitle: (name: string) => t('Send {name} a bill', { name }),
    whatForLabel: () => t('What is it for?'),
    amountLabel: () => t('How many Beans?'),
    aboutLabel: () => t('About (optional)'),
    theyChoose: (name: string) => t('{name} chooses whether to pay. Nothing is taken by itself.', { name }),
    youReceive: (amount_c: Hundredths) => tn(amount_c / 100, 'You receive {net} of {n} Bean: {rate} goes to the Commons.', 'You receive {net} of {n} Beans: {rate} goes to the Commons.', { net: n2(billNetOf(amount_c)), n: n2(amount_c), rate: marketFeeRate() }),
    sendButton: () => t('Send bill'),
    // The sender's list (§4.2): one line per bill, by where it is. "Not paid" for a declined one too.
    sentNotPaid: (name: string, whatFor: string, amount_c: Hundredths, sentOn: string) =>
        t('{name} · {whatFor} · {n} · sent {date} · not paid', { name, whatFor, n: beansAmount(amount_c), date: sentOn }),
    sentPaid: (name: string, whatFor: string, amount_c: Hundredths, paidOn: string) =>
        t('{name} · {whatFor} · {n} · paid {date} · {net} received', { name, whatFor, n: beansAmount(amount_c), date: paidOn, net: beansAmount(billNetOf(amount_c)) }),
    sentExpired: (name: string, whatFor: string, amount_c: Hundredths) =>
        t('{name} · {whatFor} · {n} · expired, not paid', { name, whatFor, n: beansAmount(amount_c) }),
    sentWithdrawn: (name: string, whatFor: string, amount_c: Hundredths) =>
        t('{name} · {whatFor} · {n} · withdrawn', { name, whatFor, n: beansAmount(amount_c) }),
    // A bill that went with an invite nobody has joined with yet (slice B3): no payer to name.
    sentAwaitingJoin: (whatFor: string, amount_c: Hundredths) =>
        t('With an invite · {whatFor} · {n} · waiting for them to join', { whatFor, n: beansAmount(amount_c) }),
    withdraw: () => t('Withdraw'),

    // Receiving and paying (§4.3)
    billFrom: (name: string) => t('📃 Bill from {name}', { name }),
    amountBeans: (amount_c: Hundredths) => beansAmount(amount_c),
    aboutListing: (title: string) => t('About: {title} ›', { title }),
    sentWaits: (sentOn: string, until: string) => t('Sent {date} · waits until {until}', { date: sentOn, until }),
    pay: (amount_c: Hundredths) => t('Pay {n}', { n: beansAmount(amount_c) }),
    decline: () => t('Decline'),
    message: (name: string) => t('Message {name}', { name }),
    payConfirmTitle: (name: string, amount_c: Hundredths) => t('Pay {name} {n}?', { name, n: beansAmount(amount_c) }),
    payConfirmBody: () => t("It goes now and can't be undone."),
    payConfirmYes: () => t('Pay'),
    declined: (name: string) => t("Declined. {name} isn't told.", { name }),
    strangerBanner: (name: string) =>
        t("⚠️ You haven't dealt with {name} before. Only pay for something you agreed to. BeanPool and this community never send bills.", { name }),
    block: () => t('Block'),
    report: () => t('Report'),
    postOffer: () => t('Post an Offer'),

    // The five money lines (§4.3): billMoneyLine picks one.
    holds: (held_c: Hundredths, after_c: Hundredths) => t('You have {held}. After this: {after}.', { held: beansAmount(held_c), after: n2(after_c) }),
    onCredit: (below_c: Hundredths, line_c: Hundredths) => t('This takes you to {below} below zero. Your line goes to {line}.', { below: beansAmount(below_c), line: n2(line_c) }),
    openLine: () => t('Post an Offer to open your credit line, then you can pay this.'),
    firstBillHeldOnly: (held_c: Hundredths, until: string) =>
        t('A first bill from someone can only be paid with Beans you hold. You hold {held}. Earn Beans by selling or helping: post an Offer. The bill waits until {date}.', { held: n2(held_c), date: until }),
    nothingToPay: (amount_c: Hundredths, until: string) =>
        t('You need {n} to pay this. Earn Beans by selling or helping: post an Offer. The bill waits until {date}.', { n: beansAmount(amount_c), date: until }),

    // Bell, notices and the Ledger (§4.4)
    noticeTitle: () => t('📃 Bill'),
    arrived: (name: string, whatFor: string, amount_c: Hundredths) =>
        t('{name} sent you a bill: {whatFor} · {n}. You choose whether to pay.', { name, whatFor, n: beansAmount(amount_c) }),
    needsKnown: (name: string, whatFor: string, amount_c: Hundredths) =>
        t('Bill from {name}: {whatFor} · {n}', { name, whatFor, n: beansAmount(amount_c) }),
    needsStranger: (name: string, whatFor: string, amount_c: Hundredths) =>
        t("Bill from {name}, who you haven't dealt with: {whatFor} · {n}", { name, whatFor, n: beansAmount(amount_c) }),
    /** The ledger row's memo, both sides (the apps add "to" or "from" the other as every Ledger row does). */
    memo: (whatFor: string) => t('Bill · {whatFor}', { whatFor }),
    paidToSender: (name: string, whatFor: string, amount_c: Hundredths) =>
        tn(amount_c / 100, '{name} paid your bill: {whatFor} · {n} Bean ({net} after the {rate} market fee).', '{name} paid your bill: {whatFor} · {n} Beans ({net} after the {rate} market fee).', { name, whatFor, n: n2(amount_c), net: n2(billNetOf(amount_c)), rate: marketFeeRate() }),

    // Limits and refusals (§4.1, §4.4). The per-person limit counts declined bills too, so it never gives a decline away.
    limitSent: (n: number, when: string) => tn(n, "You've sent {n} bill today. More from {time}.", "You've sent {n} bills today. More from {time}.", { time: when }),
    limitNewPeople: (n: number, when: string) => tn(n, "You've sent bills to {n} person you haven't dealt with today. More from {time}.",
        "You've sent bills to {n} people you haven't dealt with today. More from {time}.", { time: when }),
    limitToOne: (n: number, name: string, when: string) => tn(n, "You've sent {name} {n} bill in 30 days that isn't paid. More from {time}.",
        "You've sent {name} {n} bills in 30 days that aren't paid. More from {time}.", { name, time: when }),
    limitOut: (n: number) => tn(n, "You have {n} bill out that isn't paid. Withdraw it, or wait for it to be paid or to expire.",
        "You have {n} bills out that aren't paid. Withdraw one, or wait for one to be paid or to expire."),
    onHold: () => t("Your bills are on hold while this community's owners look at reports about them."),
    payOnHold: () => t("This bill is on hold while this community's owners look at reports about its sender."),
    badAmount: () => t('A bill asks for more than 0 and at most 2,000 Beans.'),
    badWhatFor: () => t('Say what the bill is for in 3 to 80 characters.'),
    notAMember: () => t('A bill goes to a member of this community.'),
    notYourself: () => t("You can't send yourself a bill."),
    noEnterprisePayer: () => t("An enterprise can't pay bills yet, so it can't be sent one."),
    notYourListing: () => t('A bill can be about one of your own listings only.'),
    notYourStanding: () => t('A bill can be about the standing deal between you two only.'),
    notWaiting: () => t("This bill isn't waiting to be paid any more."),
    notYours: () => t('This bill is not yours.'),
    idReused: () => t('That bill id was already used for a different bill. Nothing was sent.'),
    badId: () => t("A bill's id is 8 to 128 letters, digits, - or _. Nothing was sent."),
    billerGone: () => t("This bill can't be paid: its sender's account is closed or paused."),

    // The owners' notice when three members' reports hold a sender's bills (§4.4): who, how many, one action.
    heldForOwners: (name: string, reporters: number) =>
        tn(reporters, "{name}'s bills are on hold: {n} member reported them within 7 days. Look at the reports to clear the hold.",
            "{name}'s bills are on hold: {n} members reported them within 7 days. Look at the reports to clear the hold.", { name }),

    // Your deals → Bills, both apps (slice B2).
    tab: () => t('Bills'),
    toPayTab: () => t('To pay'),
    sentTab: () => t('Sent', undefined, 'bills sent'),
    noneToPay: () => t('No bills are waiting for you.'),
    noneSent: () => t("You haven't sent a bill."),
    readFailed: () => t("Your bills couldn't be read just now. Check your connection and try again."),
    paid: (name: string, amount_c: Hundredths) => t('Paid: {n} to {name}.', { n: beansAmount(amount_c), name }),
    payConfirmCancel: () => t('Cancel'),
    close: () => t('Close'),
    // A lost answer (billAnswerLost) never says nothing happened: it may have gone through, and the same press finds out.
    payLost: () => t("Your community's server didn't answer, so this bill may have been paid. Press Pay again to find out: it is never paid twice."),
    declineLost: () => t("Your community's server didn't answer, so this bill may have been declined. Press Decline again to find out."),
    withdrawLost: () => t("Your community's server didn't answer, so this bill may have been withdrawn. Press Withdraw again to find out."),
    reportLost: () => t("Your community's server didn't answer, so your report may have gone. Send it again to find out."),
    // The payer's balance on the sheet: Pay waits, saying so, until the node's own read lands; a failed read says so, with a retry.
    balanceReading: () => t('Reading your balance from your community…'),
    balanceFailed: () => t("Your balance couldn't be read just now, so Pay waits. Check your connection and try again."),
    tryAgain: () => t('Try again'),
};

/** The payer's balance as the node reads it for them (GET /api/ledger/balance): every figure whole hundredths. */
export interface BillBalanceRead {
    balance_c: Hundredths;
    /** The deepest they may spend now (≤ 0): what their live Offers unlock of their allowance. */
    usableFloor_c: Hundredths;
    /** Their allowance's floor (≤ 0): what enough live Offers would unlock. */
    floor_c: Hundredths;
    liveOffers: number;
    /**
     * Credit someone gave them and whether it is open (the balance answer's `gift`, since #3424): one Offer shared, ever,
     * opens it. Absent from an older node, and from the node's own call (it asks credit-unlock.ts spendCheck first).
     */
    gift?: { held_c: Hundredths; open: boolean } | null;
}

/**
 * The node's balance answer (GET /api/ledger/balance: the web's getBalance, the phone's refreshBalanceFromServer) as a bill's
 * sheet reads it, or null when it is no read at all (no answer, or no balance in whole hundredths): never a figure guessed
 * from a cache or a missing field. A missing usable floor or allowance reads as 0 (no credit), so Pay is never on where the
 * node would refuse.
 */
export function billBalanceOf(answer: unknown): BillBalanceRead | null {
    const a = answer && typeof answer === 'object' ? (answer as Record<string, unknown>) : null;
    if (!a || !isHundredths(a.balance_c)) return null;
    const offers = typeof a.liveOffers === 'number' && Number.isFinite(a.liveOffers) && a.liveOffers > 0 ? Math.floor(a.liveOffers) : 0;
    const g = a.gift && typeof a.gift === 'object' ? (a.gift as Record<string, unknown>) : null;
    return {
        balance_c: a.balance_c,
        usableFloor_c: isHundredths(a.usableFloor_c) ? a.usableFloor_c : 0,
        floor_c: isHundredths(a.floor_c) ? a.floor_c : 0,
        liveOffers: offers,
        ...(g && isHundredths(g.held_c) && g.held_c > 0 ? { gift: { held_c: g.held_c, open: g.open === true } } : {}),
    };
}

/** Where a sheet's balance read is: the node's figures, still being read (null too), or failed. */
export type BillBalanceState = BillBalanceRead | 'reading' | 'failed' | null;

/** Which case a payer is in: the five of the design (§4.3), and the gift that waits for a first Offer (credit unlock §2.2). */
export type BillPayCase = 'holds' | 'credit' | 'gift_waiting' | 'open_line' | 'first_bill' | 'nothing';

export interface BillMoneyLine {
    case: BillPayCase;
    /** The one line under the bill, in the payer's own figures. */
    line: string;
    /** Pay is on only where the node pays it: never a button that fails. */
    canPay: boolean;
    /** "Post an Offer" beside the line ("Post my Offer" while a gift waits: `postMine`). */
    postOffer: boolean;
    /** The button reads "Post my Offer": the gift's own sheet's button (DESIGN-credit-unlock-offer-fable.md §2.7). */
    postMine?: boolean;
}

/**
 * The floor the payer would have with a first Offer shared and one up (≤ 0): the node's usableFloorIfShared, from the same
 * balance answer, by the one ladder (credit-standing offerLadder). Only while their gift waits.
 */
function floorIfShared(read: BillBalanceRead): number {
    const line = Math.abs(Math.min(0, isHundredths(read.floor_c) ? read.floor_c : 0));
    return -offerLadder(line, read.gift?.held_c ?? 0, true).openAt(Math.max(1, Number(read.liveOffers) || 0));
}

/**
 * The one money line for a bill of `amount_c`, from the payer's balance read: the five cases of the design (§4.3) and the
 * waiting gift, the same function the node pays by (engine/bills.ts), so Pay is never on where the node refuses.
 *  - holds: they hold enough. Pay.
 *  - credit: the credit line may pay it (`creditOpen`) and has room. Pay.
 *  - gift_waiting: the line may pay it, credit someone gave them waits for a first Offer, and sharing one would make this
 *    payable (the node's spendCheck `gift_waiting`, which it answers first: bill_gift_waiting). The gift's own line, with
 *    who gave it when `gift` (Home's `me.gift` or a refusal's `gift`) names them, else "Post an Offer to open your credit
 *    line…", which stays true. Post my Offer.
 *  - open_line: the line may pay it and their allowance would cover it, but no Offer is live. Post an Offer.
 *  - first_bill: a first bill, and they hold some Beans but too few. Post an Offer.
 *  - nothing: anything else. Post an Offer.
 * `until` is the day the bill waits until, written as the app writes a date. `who`: the gift as an answer names its givers,
 * and the community's own name.
 */
export function billMoneyLine(amount_c: Hundredths, read: BillBalanceRead, creditOpen: boolean, until: string, who?: { gift: unknown; community: string }): BillMoneyLine {
    const balance = isHundredths(read.balance_c) ? read.balance_c : 0;
    const usable = isHundredths(read.usableFloor_c) ? Math.min(0, read.usableFloor_c) : 0;
    const allowance = isHundredths(read.floor_c) ? Math.min(0, read.floor_c) : 0;
    const after = balance - amount_c;
    if (after >= 0) return { case: 'holds', line: billLines.holds(balance, after), canPay: true, postOffer: false };
    if (creditOpen && after >= usable) return { case: 'credit', line: billLines.onCredit(-after, -usable), canPay: true, postOffer: false };
    if (creditOpen && read.gift && read.gift.held_c > 0 && !read.gift.open && after >= floorIfShared(read)) {
        const facts = who ? giftFactsOf(who.gift) : null;
        const named = facts && !facts.open ? giftWaitingLine(facts, who?.community) : null;
        return { case: 'gift_waiting', line: named ?? billLines.openLine(), canPay: false, postOffer: true, postMine: true };
    }
    if (creditOpen && (Number(read.liveOffers) || 0) === 0 && after >= allowance) {
        return { case: 'open_line', line: billLines.openLine(), canPay: false, postOffer: true };
    }
    if (!creditOpen && balance > 0) return { case: 'first_bill', line: billLines.firstBillHeldOnly(balance, until), canPay: false, postOffer: true };
    return { case: 'nothing', line: billLines.nothingToPay(amount_c, until), canPay: false, postOffer: true };
}

/** One "Needs you" line for a bill waiting on its payer (§4.4). */
export interface BillNeedsLine {
    billId: string;
    label: string;
    /** From someone the payer knows: amber and counted. From a stranger: listed, calm, never counted (needsYouCounts). */
    accent: boolean;
}

/** The payer's line for a bill waiting on them, or null for any other bill or reader. */
export function billNeedsLine(b: Pick<BillView, 'id' | 'role' | 'state' | 'billerName' | 'whatFor' | 'amount_c' | 'known'>): BillNeedsLine | null {
    if (b.role !== 'to-pay' || b.state !== 'sent') return null;
    const known = b.known === true;
    const name = b.billerName || t('A member');
    return {
        billId: b.id,
        label: known ? billLines.needsKnown(name, b.whatFor, b.amount_c) : billLines.needsStranger(name, b.whatFor, b.amount_c),
        accent: known,
    };
}

/** The sender's line for one of their bills (§4.2), by where it is; `day` writes a date as the app does. */
export function billSentLine(b: Pick<BillView, 'payerName' | 'whatFor' | 'amount_c' | 'state' | 'sentAt' | 'paidAt' | 'awaitingJoin'>, day: (iso: string) => string): string {
    if (b.awaitingJoin && b.state === 'sent') return billLines.sentAwaitingJoin(b.whatFor, b.amount_c);
    const name = b.payerName || t('A member');
    if (b.state === 'paid') return billLines.sentPaid(name, b.whatFor, b.amount_c, day(b.paidAt || b.sentAt));
    if (b.state === 'expired') return billLines.sentExpired(name, b.whatFor, b.amount_c);
    if (b.state === 'withdrawn') return billLines.sentWithdrawn(name, b.whatFor, b.amount_c);
    return billLines.sentNotPaid(name, b.whatFor, b.amount_c, day(b.sentAt));
}

// ── The apps' bill screens (slice B2): one model for both, so the phone and the web say the same at every step ──────────

/** A fresh id for a payment's retry or a bill's send: an app's UUID. `rand` is for tests. */
export const billNewId: (rand?: (n: number) => Uint8Array) => string = standingChangeId;

/** Whether `b` waits on `me` now: theirs to pay, not answered, and not past its 30 days (an expiry not yet flipped too). */
export function billWaitsOn(b: Pick<BillView, 'role' | 'payerPublicKey' | 'state' | 'expiresAt'>, me: string, now: number): boolean {
    return !!me && b.role === 'to-pay' && b.payerPublicKey === me && b.state === 'sent' && Date.parse(b.expiresAt) > now;
}

/** The payer's sheet for one bill (design §4.3): every line and button both apps draw, in order. */
export interface BillPaySheet {
    billId: string;
    title: string;
    whatFor: string;
    amount: string;
    /** "About: Room at Rob's ›" and the listing it opens, when the bill names one of the sender's listings. */
    about: string | null;
    aboutPostId: string | null;
    sent: string;
    /** A sender the payer hasn't dealt with (the message-request rule): the warning, with Block and Report beside Decline. */
    stranger: string | null;
    /** The one money line, from the node's own balance read; null until it lands, and Pay stays off until it does. */
    money: BillMoneyLine | null;
    /** In place of the money line until the node's read lands: the reading line, or, when it failed, why Pay waits. */
    balanceWait: string | null;
    /** "Try again" beside a failed balance read: it reads the node again. Null otherwise. */
    balanceRetry: string | null;
    pay: string;
    canPay: boolean;
    decline: string;
    message: string;
    block: string | null;
    /** Beside Block: what the moderators see of it, the Block sheet's line ({@link blockCountLine}). Null where Block isn't offered. */
    blockNote: string | null;
    report: string | null;
    postOffer: string | null;
    confirmTitle: string;
    confirmBody: string;
    confirmYes: string;
}

/**
 * The payer's sheet for `b`, or null when it is not waiting on `me` now (any other reader, or a bill paid, declined,
 * withdrawn or past its 30 days). `read` is the payer's balance as the NODE reads it (billBalanceOf), 'reading' (or null)
 * until it lands, 'failed' when it couldn't be read: Pay is on only from the node's figures, never a cached copy's; `day`
 * writes a date as the app does.
 */
export function billPaySheet(b: BillView, me: string, read: BillBalanceState, now: number, day: (iso: string) => string, who?: { gift: unknown; community: string }): BillPaySheet | null {
    if (!billWaitsOn(b, me, now)) return null;
    const name = b.billerName || t('A member');
    const until = day(b.expiresAt);
    const figures = read && typeof read === 'object' ? read : null;
    const money = figures ? billMoneyLine(b.amount_c, figures, b.creditOpen === true, until, who) : null;
    const stranger = b.known !== true;
    return {
        billId: b.id,
        title: billLines.billFrom(name),
        whatFor: b.whatFor,
        amount: billLines.amountBeans(b.amount_c),
        about: b.postId && b.postTitle ? billLines.aboutListing(b.postTitle) : null,
        aboutPostId: b.postId && b.postTitle ? b.postId : null,
        sent: billLines.sentWaits(day(b.sentAt), until),
        stranger: stranger ? billLines.strangerBanner(name) : null,
        money,
        balanceWait: figures ? null : read === 'failed' ? billLines.balanceFailed() : billLines.balanceReading(),
        balanceRetry: !figures && read === 'failed' ? billLines.tryAgain() : null,
        pay: billLines.pay(b.amount_c),
        canPay: money?.canPay === true,
        decline: billLines.decline(),
        message: billLines.message(name),
        block: stranger ? billLines.block() : null,
        blockNote: stranger ? blockCountLine(b.billerName) : null,
        report: stranger ? billLines.report() : null,
        postOffer: money?.postMine ? t(GIFT_WORDS.post) : money?.postOffer ? billLines.postOffer() : null,
        confirmTitle: billLines.payConfirmTitle(name, b.amount_c),
        confirmBody: billLines.payConfirmBody(),
        confirmYes: billLines.payConfirmYes(),
    };
}

/** One row of Your deals → Bills → To pay: the bell's line for it (amber from someone the payer knows); a tap opens its sheet. */
export function billToPayRow(b: BillView, me: string, now: number): BillNeedsLine | null {
    return billWaitsOn(b, me, now) ? billNeedsLine(b) : null;
}

/** One row of Your deals → Bills → Sent (design §4.2): its line, and Withdraw while it is not paid and not past its 30 days. */
export interface BillSentRow { billId: string; line: string; withdraw: string | null }

/**
 * The row for a bill `actingAs` sent (the member, or the enterprise whose list it is), or null for anyone else's. A declined
 * bill reads as not paid (the node sends it as `sent`), so Withdraw is offered on it too and never tells a decline apart.
 */
export function billSentRow(b: BillView, actingAs: string, now: number, day: (iso: string) => string): BillSentRow | null {
    if (b.role !== 'sent' || !actingAs || b.billerPublicKey !== actingAs) return null;
    // A bill that went with an invite nobody has joined with yet (slice B3): it has no 30 days until someone joins, and it goes
    // with its invite (revoked or lapsed, the invite takes it), so its row says so and offers no Withdraw of its own.
    if (b.awaitingJoin && b.state === 'sent') return { billId: b.id, line: billSentLine(b, day), withdraw: null };
    const lapsed = b.state === 'sent' && !(Date.parse(b.expiresAt) > now);
    const line = lapsed ? billLines.sentExpired(b.payerName || t('A member'), b.whatFor, b.amount_c) : billSentLine(b, day);
    return { billId: b.id, line, withdraw: b.state === 'sent' && !lapsed ? billLines.withdraw() : null };
}

/**
 * Where a door to a bill lands (a bell row, a push or a notice names it by id; the node sends `{ screen: 'bill', billId }`
 * to BOTH sides, engine/bills.ts tell()): the list that holds it, on that tab. Waiting on `me`: To pay, with its sheet. One
 * `me` sent: Sent, with its row shown (`shown`), in any state (open, paid, declined as not paid, expired, withdrawn). In no
 * list: the node lists a payer's bill only while it waits on them, so it is one that no longer does (paid, declined,
 * withdrawn, expired), and the plain line says so. Never "not waiting" for a bill a list holds.
 */
export interface BillDoor { side: 'to-pay' | 'sent'; open: BillBinding | null; shown: string | null; said: string | null }

export function billDoor(lists: { toPay: readonly BillView[]; sent: readonly BillView[] }, billId: string, me: string, now: number): BillDoor {
    const toPay = lists.toPay.find((x) => x.id === billId);
    if (toPay && billToPayRow(toPay, me, now)) return { side: 'to-pay', open: billBinding(toPay), shown: toPay.id, said: null };
    const sent = lists.sent.find((x) => x.id === billId);
    if (sent && billSentRow(sent, me, now, (iso) => iso)) return { side: 'sent', open: null, shown: sent.id, said: null };
    return { side: 'to-pay', open: null, shown: null, said: billLines.notWaiting() };
}

/** What a payer's sheet was opened for: the exact bill (its id, and what it asks, of whom, from whom). */
export interface BillBinding { id: string; amount_c: Hundredths; whatFor: string; billerPublicKey: string; payerPublicKey: string }

export function billBinding(b: Pick<BillView, 'id' | 'amount_c' | 'whatFor' | 'billerPublicKey' | 'payerPublicKey'>): BillBinding {
    return { id: b.id, amount_c: b.amount_c, whatFor: b.whatFor, billerPublicKey: b.billerPublicKey, payerPublicKey: b.payerPublicKey };
}

/**
 * The bill an open sheet acts on, as the latest read lists it, or null once that bill is gone or changed: no longer listed
 * (paid, declined, withdrawn, expired, its sender blocked or held), no longer waiting on `me`, or anything it asks changed.
 * Both apps close the sheet on null and forget it, so it never opens again by itself and acts only on the exact bill.
 */
export function billBoundSheet(opened: BillBinding, latest: readonly BillView[], me: string, now: number): BillView | null {
    const b = latest.find((x) => x.id === opened.id && x.role === 'to-pay');
    if (!b || !billWaitsOn(b, me, now)) return null;
    if (b.amount_c !== opened.amount_c || b.whatFor !== opened.whatFor || b.billerPublicKey !== opened.billerPublicKey
        || b.payerPublicKey !== opened.payerPublicKey) return null;
    return b;
}

/** A payment's retry id, for one bill: kept while the sheet is open on that bill, a new one for any other. */
export interface BillPayRequest { billId: string; requestId: string }

export function billPayRequestFor(prev: BillPayRequest | null, billId: string, make: () => string = () => billNewId()): BillPayRequest {
    return prev && prev.billId === billId ? prev : { billId, requestId: make() };
}

/** Everything a send carries (POST /api/bills) but its id. */
export interface BillDraft { to: string; amount_c: Hundredths; whatFor: string; postId: string | null; standingId: string | null }

/**
 * The id a send goes with: the same one again only for exactly the same bill (a retry, which the node answers with the
 * first), a new one the moment anything in it changes, so an edited bill is never refused as the first one's retry.
 */
export function billSendIdFor(prev: { id: string; draft: BillDraft } | null, draft: BillDraft, make: () => string = () => billNewId()): { id: string; draft: BillDraft } {
    if (prev && prev.draft.to === draft.to && prev.draft.amount_c === draft.amount_c && prev.draft.whatFor === draft.whatFor
        && prev.draft.postId === draft.postId && prev.draft.standingId === draft.standingId) return prev;
    return { id: make(), draft: { ...draft } };
}

/**
 * Whether a request's answer was lost: none came (no status), a gateway's status, or a server error. It may have gone
 * through, so the app says so (billLines.payLost and the rest) and the same press, with the same id, finds out.
 */
export function billAnswerLost(e: unknown): boolean {
    const status = (e as { status?: unknown } | null)?.status;
    return typeof status !== 'number' || status === 0 || status >= 500;
}

/**
 * A Ledger row's note for a bill's payment (the node's memo `Bill · <what for>`, billLines.memo): in the member's words, with
 * the other side's name when the app knows it ("Bill · Power, October · to Rob"). Null for any other row.
 */
export function billLedgerNote(memo: string | null | undefined, sent: boolean, name: string | null | undefined): string | null {
    const m = typeof memo === 'string' ? /^Bill · ([\s\S]+)$/.exec(memo) : null;
    if (!m) return null;
    const whatFor = m[1];
    if (!name) return billLines.memo(whatFor);
    return sent ? t('Bill · {whatFor} · to {name}', { whatFor, name }) : t('Bill · {whatFor} · from {name}', { whatFor, name });
}

// ── A bill with an invite (design §4.5, slice B3) ───────────────────────────────────────────────────────────────────────

/** Whether a node's `features` says it takes bills: present, and true, only where they are on (never the global node). */
export function billsOn(features: { bills?: unknown } | null | undefined): boolean {
    return features?.bills === true;
}

/**
 * A bill that goes with an invite: what for and how many Beans, nothing else. It waits with the invite and gets its payer,
 * and its 30 days, when someone joins with it; a revoked or lapsed invite takes it with it. One bill per invite; never on an
 * offline ticket. `id` is the app's own (a retry of the same invite is the same bill).
 */
export interface InviteBill { id?: string; whatFor: string; amount_c: Hundredths }

/** The words of the invite panel's bill fold (§4.5). The boxes reuse the send sheet's labels (billLines). */
export const inviteBillLines = {
    fold: () => t('Add a bill for them (optional)'),
    /** The send sheet's "Kim chooses whether to pay", for someone who has no name here yet. */
    theyChoose: () => t('They choose whether to pay, once they have joined. Nothing is taken by itself.'),
    /**
     * No answer came to an invite sent with a bill (inviteBillAfter): the node may have made it, so never "nothing was made".
     * The same bill again keeps its id, and the node answers that with the invite it already made, so trying again finds out.
     */
    answerLost: () => t("No answer came back, so it isn't known whether the invite was made. Try the same bill again when you're online: if it was made, you'll get that invite, not a second one. A bill can't go with an offline ticket."),
    /** What the invite carries (core inviteCarries): "bill 60 Beans". */
    carries: (amount_c: Hundredths) => t('bill {n}', { n: beansAmount(amount_c) }),
};

/**
 * The fold's two boxes read as the bill they ask for: both empty is no bill (and no refusal); anything else is a bill when
 * the amount is one a bill may ask for and "what for" is 3 to 80 characters, else the send sheet's own refusal. The amount
 * is read as typed in the device's language (parseHundredths).
 */
export function inviteBillFromForm(whatFor: string, beansText: string): { bill: InviteBill | null; error: string | null } {
    const words = typeof whatFor === 'string' ? whatFor.trim() : '';
    const figure = typeof beansText === 'string' ? beansText.trim() : '';
    if (!words && !figure) return { bill: null, error: null };
    const parsed = parseHundredths(figure);
    if (!parsed.ok || !isBillAmount(parsed.value)) return { bill: null, error: billLines.badAmount() };
    const clean = billWhatForOf(words);
    if (!clean) return { bill: null, error: billLines.badWhatFor() };
    return { bill: { whatFor: clean, amount_c: parsed.value }, error: null };
}

/**
 * The id a bill with an invite goes with, which the invite panel keeps between taps (§4.5). It belongs to one exact bill: its
 * "what for" as the node stores it, and its amount. A tap that sends that same bill again sends the same id, so after a lost
 * answer the node answers with the invite it already made and writes nothing (apps/server engine/bills.ts checkInviteBill).
 * A bill changed in either box gets a new id: a new bill, on a new invite. Dropped once an invite is made, and when the node
 * says the id is spent (409 `bill_id_reused`: the invite it went with was used, revoked or lapsed).
 */
export interface InviteBillHeld { readonly key: string; readonly id: string }

/**
 * What one tap on Make invite sends as a bill (§4.5). `open` is whether the member can see the fold's boxes now: closed,
 * hidden or not offered, no bill goes and no bill refusal is shown, whatever the boxes still hold. Open, the boxes are read
 * as inviteBillFromForm reads them, and a bill goes with the id `held` has for that exact bill, or a new one from `newId`.
 * The panel keeps the `held` it returns for its next tap.
 */
export function inviteBillToSend(
    fold: { open: boolean; whatFor: string; beans: string },
    held: InviteBillHeld | null,
    newId: () => string,
): { bill: (InviteBill & { id: string }) | null; error: string | null; held: InviteBillHeld | null } {
    if (!fold.open) return { bill: null, error: null, held };
    const read = inviteBillFromForm(fold.whatFor, fold.beans);
    if (!read.bill) return { bill: null, error: read.error, held };
    const key = `${read.bill.amount_c} ${read.bill.whatFor}`;
    const id = held !== null && held.key === key ? held.id : newId();
    return { bill: { ...read.bill, id }, error: null, held: { key, id } };
}

/**
 * How the node answered a tap on Make invite when no invite came back (inviteBillAnswerOf), with a bill or without one.
 * `feature`: the switch a 404 `feature_off` names (`bills` for a bill's, `invites` for the invites' own).
 */
export type InviteBillAnswer = { kind: 'refused'; words: string; code: string | null; feature?: string } | { kind: 'lost' };

/**
 * `refused`: a 4xx in the node's own words, which it answers before writing anything (a bill's or an invite's refusal), or a
 * busy network's answer (`busy`, which never reached the node), in the busy sentence. `lost`: anything else (no answer, a cut
 * answer, a page that is not the node's (`unsaid`), a 5xx), after which nobody here knows whether the invite was made.
 */
export function inviteBillAnswerOf(status: number | null | undefined, words: string | null | undefined, code: unknown, unsaid = false, feature?: unknown): InviteBillAnswer {
    if (code === BUSY_CODE) return { kind: 'refused', words: busyWords(), code: BUSY_CODE };
    if (typeof status === 'number' && status >= 400 && status < 500 && !unsaid && typeof words === 'string' && words) {
        return { kind: 'refused', words, code: typeof code === 'string' ? code : null, ...(typeof feature === 'string' ? { feature } : {}) };
    }
    return { kind: 'lost' };
}

/**
 * After a tap that sent a bill and got no invite back: what the member reads, and the id the panel keeps. Refused: the node's
 * words, under "Could not add the bill" for a bill's own code or the bills switch being off; the id kept, or dropped when the
 * node says it is spent. Lost: never "nothing was made"; the same bill keeps its id, so trying it again finds out; no offline
 * ticket, which would carry no bill.
 */
export function inviteBillAfter(held: InviteBillHeld | null, answer: InviteBillAnswer): { held: InviteBillHeld | null; title: string; words: string } {
    if (answer.kind === 'refused') {
        const billsOwn = (answer.code !== null && /^bills?_/.test(answer.code)) || (answer.code === 'feature_off' && answer.feature === 'bills');
        return {
            held: answer.code === 'bill_id_reused' ? null : held,
            title: billsOwn ? t('Could not add the bill') : t('Invite not made'),
            words: answer.words,
        };
    }
    return { held, title: t('No answer'), words: inviteBillLines.answerLost() };
}

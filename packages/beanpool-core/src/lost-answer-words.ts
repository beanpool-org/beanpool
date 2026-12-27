/**
 * What both apps say when a write's answer was lost and a second send of it is harmless: no answer came, a gateway's page
 * came in the community's place, a server error, or a 2xx whose body was not the community's. The community may have done
 * it before the answer was lost, so these never say nothing happened; the same press finds out, because the community
 * answers a repeat as done. A payment, whose repeat would pay twice, has its own words (names-list-debts.ts PAY_UNANSWERED).
 * word() keys: t()'d where shown (the web's lib/lost-answer.ts; the phone's utils/db.ts throws the English, and
 * components/signed-request-lines.ts and components/welcome/welcome-lines.ts word it).
 */
import { word } from './words.js';

export const LOST_ANSWER_WORDS = {
    /**
     * A friend's removal (POST /api/friends/remove): a second removal of one the community already took off is answered
     * "not found", which both apps read as done (friend-removal.ts friendRemovalNoneThere).
     */
    friendRemoval: word('Your community’s server didn’t answer, so they may have been removed from your friends. Remove them again to find out.'),
    /**
     * An invite's redeem (POST /api/invite/redeem, /api/invite/redeem-offline): the community answers a second redeem by
     * the same key as a member already (apps/server engine/invites.ts `alreadyMember`), and spends no second invite.
     */
    join: word('Your community’s server didn’t answer, so you may have joined already. Try again to find out: you are never joined twice.'),
    /**
     * An event's edit (POST /api/marketplace/posts/update): said wherever the host is by then, so it sends them to the
     * event, which shows what was saved.
     */
    eventEdit: word('Your community’s server didn’t answer, so your changes to the event may or may not have been saved. Open the event to check.'),
    /**
     * Accept (POST /api/marketplace/posts/accept) and Ask (…/request): the node refuses a second deal by the same member on
     * the listing (`deal_open`, apps/server engine/escrow.ts) and answers a waiting request with itself, so pressing again
     * never makes a second one.
     */
    takeUp: word('Your community’s server didn’t answer, so we couldn’t confirm this. Look in Your deals before you try again: a second one is never made.'),
} as const;

/**
 * The title over a lost answer's line where a dialog has one (the phone's alerts: a friend's removal, an invite's redeem, a
 * pledge, a sweep): it claims no outcome, as the line under it says the community may have done it. Never a failure's title
 * ("Not removed", "Redemption Failed", "Pledge Failed") over a line that says it may have gone through. The same words as a
 * bill's lost answer (bills.ts inviteBillAfter). The web shows these lines with no title.
 */
export const LOST_ANSWER_TITLE_WORDS = {
    title: word('No answer'),
} as const;

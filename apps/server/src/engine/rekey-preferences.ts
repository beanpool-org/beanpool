/**
 * A member's preferences when a re-key gives their account a new key (engine/key-move.ts, on the main server and on a
 * standby that follows it): which move, and why.
 *
 * The new key has 12 new words. A preference that says something of the old key's words, or of its way back, would be read
 * as said of the new ones: with `words_kept` carried over, Home stopped asking and signing out said "To come back, you will
 * need your 12 words" to a member who had never seen them written down (deciding review of #3499). So those stay behind and
 * the account asks again by itself. Everything else is the member's own choice, whatever key they hold, and moves whole.
 *
 * Every key the server keeps is here, held to it by test-home-way-back.ts §9: a new preference says here whether it speaks
 * of the member's words before a re-key can carry it. A key not listed is one no build reads, and moves as it is.
 *
 * A leaf: no import, so the standby's import can use it. The keys are written out; the test holds each to its own constant.
 */
export type RekeyedPreference = {
    /** `whole`: as it is. `never`: it stays behind. `without-way-back`: all but when "Your way back in" was put away. */
    moves: 'whole' | 'never' | 'without-way-back';
    why: string;
};

const SWITCH: RekeyedPreference = { moves: 'whole', why: 'Which pushes the member wants, on any phone.' };
const STEP: RekeyedPreference = { moves: 'whole', why: 'A First step the member did here; none of them is about the 12 words.' };
const TOLD: RekeyedPreference = { moves: 'whole', why: 'When a push that goes at most once a day last went to this member: dropped, a second could go the same day.' };

export const REKEYED_PREFERENCES: Readonly<Record<string, RekeyedPreference>> = {
    words_kept: { moves: 'never', why: "“I still have my 12 words”, said of the old key's words. The new key's are said by the member, on the re-key's last screen or later." },
    'home.layout': { moves: 'without-way-back', why: "Which cards are on Home and what else was put away are the member's. When “Your way back in” was put away was about the old key: kept, it holds the card back for up to 90 days." },
    interests: { moves: 'whole', why: 'What the member starred.' },
    'interests.updatedAt': { moves: 'whole', why: 'When those last changed: it goes where they go, so an older list never wins over them.' },
    tour: { moves: 'whole', why: 'The tour, done or skipped by the member, on any phone.' },
    saw_ledger: { moves: 'whole', why: 'The member has seen the ledger: nothing to do with a key.' },
    step_area: STEP,
    step_photo: STEP,
    step_post: STEP,
    step_hello: STEP,
    step_watch: STEP,
    step_ledger: STEP,
    notify_chat: SWITCH,
    notify_marketplace: SWITCH,
    notify_escrow: SWITCH,
    notify_recovery: SWITCH,
    notify_knocks: SWITCH,
    notify_asked: SWITCH,
    notify_forum: SWITCH,
    notify_new_events: SWITCH,
    event_reminder_offsets: { moves: 'whole', why: 'How long before an event the member is reminded.' },
    'asked_push.sentAt': TOLD,
    'event_new_push.sentAt': TOLD,
    holiday_mode: { moves: 'whole', why: 'The member is away, or not: a new phone does not bring them back to the Market.' },
    show_as_connection_in_common: { moves: 'whole', why: 'Whether others may see them as a connection in common: turned off, it must stay off.' },
    find_by_name: { moves: 'whole', why: 'The card that lets others find them by name, signed by the old key: under the new one it finds nobody until their app signs another (engine/find-by-name.ts). It says nothing of their words.' },
};

/** `home.layout` without when "Your way back in" was put away, all else as it was; the same text when it holds none. */
function withoutWayBackPutAway(value: string): string {
    let layout: unknown;
    try { layout = JSON.parse(value); } catch { return value; }
    const dismissed = layout && typeof layout === 'object' ? (layout as { dismissed?: unknown }).dismissed : undefined;
    if (!dismissed || typeof dismissed !== 'object' || !Object.prototype.hasOwnProperty.call(dismissed, 'safety')) return value;
    const { safety: _putAway, ...others } = dismissed as Record<string, unknown>;
    return JSON.stringify({ ...(layout as object), dismissed: others });
}

/** What the preference `key`, holding `value` under the old key, holds under the new one; null: it stays behind. */
export function rekeyedPreference(key: string, value: string): string | null {
    const moves = Object.prototype.hasOwnProperty.call(REKEYED_PREFERENCES, key) ? REKEYED_PREFERENCES[key].moves : 'whole';
    if (moves === 'never') return null;
    return moves === 'without-way-back' ? withoutWayBackPutAway(value) : value;
}

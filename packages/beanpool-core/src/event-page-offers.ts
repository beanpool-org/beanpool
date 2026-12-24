/**
 * What an event's page offers that looks ahead (sweep 23 Dec, A16): the answer (Going / Interested), Add to calendar and
 * Remind me. An event that has ended offers none of them: "This event has ended." over an active Going, a calendar entry
 * and a reminder read as if it were still to come. Share stays (a past event can still be passed on), and so do the
 * chat, the counts and the note. The host has no answer and no reminder (decision 2), and a member's copy on the global
 * community has its door instead of an answer. A cancelled event keeps its own rule (its answer can still be cleared).
 * Both apps' event pages ask this, so the phone and the web offer the same.
 */
export interface EventPageAsk {
    /** The event is over: its end (or its start, with no end) is past, and it was not cancelled. */
    ended: boolean;
    /** The reader is the host. */
    host: boolean;
    /** The page is a member's copy of an event (core eventCopyOf), not the event itself. */
    copy: boolean;
}

export interface EventPageOffers {
    /** Going / Interested. */
    answer: boolean;
    /** 📅 Add to calendar. */
    calendar: boolean;
    /** The Remind me box. */
    reminder: boolean;
}

export function eventPageOffers({ ended, host, copy }: EventPageAsk): EventPageOffers {
    return {
        answer: !ended && !host && !copy,
        calendar: !ended,
        reminder: !ended && !host && !copy,
    };
}

/**
 * WHOSE PIN IT IS (deciding review of #3580): the Map's one New Post form is an Offer, a Need, a poll or an event in turn, and
 * an event's place can be someone's home. So the form holds two pins, and which one it shows and sends is read from its kind
 * here, never copied across as the kind changes:
 *  - an Offer or a Need has the pin placed in an Offer or a Need, and never an event's;
 *  - an event has its own, or until one is placed there the Offer's or Need's: that was chosen for a public listing;
 *  - a poll has none.
 */
type Kind = 'offer' | 'need' | 'poll' | 'event';
export type PinSource = 'mine' | 'pin' | null;
export interface FormPin {
    lat: number;
    lng: number;
    /** Rounded to about 100 m. `exact` is then the spot behind it, for "Use the exact spot"; null once the form was put away. */
    approximate: boolean;
    exact: { lat: number; lng: number } | null;
    /** The button that set it, to light it; a kept or copied pin doesn't say. */
    source: PinSource;
}
export interface FormPins {
    listing: FormPin | null;
    /** Undefined: none placed in an event yet. Null: taken off there (the pin step is open), so the listing's doesn't stand in. */
    event?: FormPin | null;
}
export const NO_PINS: FormPins = { listing: null };

/** The pin a form of this kind shows and sends. */
export function pinOf(kind: Kind, pins: FormPins): FormPin | null {
    if (kind === 'poll') return null;
    return kind === 'event' && pins.event !== undefined ? pins.event : pins.listing;
}

/** A pin placed, or taken off (null), in a form of this kind: the other's stays as it is. */
export function pinPut(kind: Kind, pins: FormPins, pin: FormPin | null): FormPins {
    return kind === 'event' ? { ...pins, event: pin } : { ...pins, listing: pin };
}

/** An event's Copy or Edit: its own place, or none, and no other post's. */
export function eventPinOnly({ lat, lng }: { lat: number | null; lng: number | null }): FormPins {
    return { listing: null, event: lat != null && lng != null ? { lat, lng, approximate: false, exact: null, source: null } : null };
}

/**
 * The form put away: a pin waits only with something written that it is for, at the precision the member chose, never with the
 * exact spot behind an Approximate one. `words`: a title, words or a photo, which every kind has. `event`: a field only an
 * event has; with nothing else to wait with, the pin the event shows is the event's alone from here on.
 */
export function pinsPutAway(pins: FormPins, waits: { words: boolean; event: boolean }): FormPins {
    const away = (pin: FormPin | null) => pin && { ...pin, exact: null };
    const event = waits.words ? pins.event : waits.event ? pinOf('event', pins) : null;
    return { listing: waits.words ? away(pins.listing) : null, ...(event ? { event: away(event) } : {}) };
}

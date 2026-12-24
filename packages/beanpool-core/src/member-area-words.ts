/**
 * "Roughly where are you?": one wording for both apps (design DESIGN-global-sync-by-area §3.2), asked at signup after
 * the photo on a community that gives each member the listings near their area (`features.nearbyListings`), and again
 * in Settings → Your area. Plain words, says why, says the limits honestly: 0.1° is 11 km north-south and narrower
 * east-west, so "about 10 km". No currency.
 */
import { t, word, type WordKey } from './words.js';

export const AREA_STEP_WORDS = {
    title: word('Roughly where are you?'),
    // A poll has no place of its own and is shown at its author's area (§3.4, Q4), to every reader of it, so this line
    // says so rather than "only a distance" (deciding review of #1766, B1; wording: director, 2026-10-11).
    privacy: word('We keep your area to about 10 km, never your exact spot. Other members see how far away you are, and a poll you make is shown at your area.'),
    useLocation: word('Use my location'),
    typeTown: word('Type a town or suburb'),
    skip: word('Skip for now'),
    later: word('You can change or clear this any time in Settings → Your area.'),
    settingsRow: word('Your area'),
    notSet: word('Not set'),
} as const;

/** What an address search says, so a form that reuses the event form's search can say it in its own words. */
export interface AddressSearchWords {
    /** The box's label (a screen reader's, on the phone). */
    label: string;
    placeholder: string;
    /** The search itself is down. */
    unavailable: string;
    noMatches: string;
    /** Where the matches come from, and that what is typed is sent there. */
    source: string;
    /** A match, to a screen reader. */
    pickLabel?: (place: string) => string;
}

/**
 * The area step's town search (deciding review of #1766, N3): there is no map on the step, so no map or pin; it asks for
 * a town or suburb, not a street address, since only a 10 km area is kept and Nominatim gets whatever is typed.
 */
export const AREA_TOWN_SEARCH_WORDS = {
    // word() keys, so the phone shows each through t() in the member's language (Your area, translation S1).
    label: word('Find your town or suburb'),
    placeholder: word('Town or suburb'),
    unavailable: word("Town search isn't working right now. Use my location instead, or skip for now."),
    noMatches: word('No matches. Try the name of a town or suburb nearby.'),
    source: word('Places from OpenStreetMap. What you type here is sent to them.'),
    pickLabel: (place: string) => t('Choose {place}', { place }),
} satisfies AddressSearchWords;

/**
 * "Find your community"'s town search (Marty, 14 Oct: "find your community using your location or enter your location
 * manually"): the quiet second way, beside "Use my location", on the phone's find screen and the web's Home card. A town
 * or suburb, not a street: only a rough point is kept, and Nominatim gets whatever is typed.
 */
export const FIND_TOWN_SEARCH_WORDS = {
    // word() keys, so the phone shows each through t() in the member's language (Find a community, words S3l); the
    // same English where they are shown as written.
    label: word('Your town or suburb'),
    placeholder: word('Your town or suburb'),
    unavailable: word("Town search isn't working right now. Use your location, or search by name."),
    noMatches: word('No matches. Try the name of a town or suburb nearby.'),
    source: word('Places from OpenStreetMap. What you type here is sent to them.'),
    pickLabel: (place: string) => t('Look near {place}', { place }),
} satisfies AddressSearchWords;

/** The link that opens it, beside "Use my location". */
export const TYPE_YOUR_TOWN = word('or type your town');

/** The same, quieter, once the place came from the device or the account's area: the member may be looking elsewhere. */
export const NOT_HERE_TYPE_YOUR_TOWN = word('Not here? Type your town');

/** The why line, with the node's own numbers when it says them (`features.nearbyListings`), else the decided 500 / 250 km. */
export function areaWhyLine(limits?: { radiusKm: number; max: number } | null): string {
    const max = limits?.max ?? 500;
    const km = limits?.radiusKm ?? 250;
    return t("The worldwide community shows you what's on offer near you: the nearest {max} listings within {km} km.", { max, km });
}

/** Settings' line: "About 10 km around <town or lat, lng>", or "Not set". */
export function describeArea(area: { lat: number; lng: number } | null | undefined, placeName?: string | null): string {
    if (!area) return t(AREA_STEP_WORDS.notSet);
    const where = placeName?.trim() || `${area.lat.toFixed(1)}, ${area.lng.toFixed(1)}`;
    return t('About 10 km around {place}', { place: where });
}

/**
 * A listing with no place (a poll) on a community that syncs by area takes its author's area as its place (design §3.4,
 * Q4): the node stores the area as the poll's lat/lng, and every reader of the poll gets it (apps/server
 * engine/member-area.ts). The form says so, before the member posts.
 */
export const PLACELESS_AT_AREA_NOTE = word('This poll is shown at your area (about 10 km around it) to everyone who can read it.');

/**
 * An author with no area: the listing is still accepted with no place, so it is in no member's list of what is near
 * them, and anyone can still find it by searching; the form says so with this line. It says only that much, because a
 * member with no area of their own may still get it among the newest listings (deciding review of #1766, N2). Fully
 * true once phones (S3) and the web Market (S5) read listings by area; until then their plain reads still include it.
 */
export const PLACELESS_NO_AREA_NOTE =
    word("You haven't set your area, so members nearby won't see this poll in their list; they can still find it by searching. Set it in Settings → Your area to show it near you.");

/**
 * The note for a placeless listing's form, only on a by-area community: where it is shown when the author has an area,
 * the no-area line when the area is known to be unset, and nothing when the node couldn't be asked (rather than
 * something false). A word() key: the form shows it through t().
 */
export function placelessListingNote(byArea: boolean, area: { lat: number; lng: number } | null | undefined): WordKey | null {
    if (!byArea || area === undefined) return null;
    return area === null ? PLACELESS_NO_AREA_NOTE : PLACELESS_AT_AREA_NOTE;
}

const PLACELESS_NOTES = { atArea: PLACELESS_AT_AREA_NOTE, noArea: PLACELESS_NO_AREA_NOTE } as const;

/**
 * The same note as a form shows it, in the member's language, or null: both apps' poll forms draw it from here (the web
 * showed the key itself, so English for everyone, until B18 r3). A table read, so the words tooling follows it.
 */
export function placelessListingNoteText(byArea: boolean, area: { lat: number; lng: number } | null | undefined): string | null {
    if (!byArea || area === undefined) return null;
    return t(PLACELESS_NOTES[area === null ? 'noArea' : 'atArea']);
}

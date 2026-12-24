/**
 * A name box that holds no name (Marty, 14 Nov 2026, card callsign-link-guard: "Yes, both apps"). On 5 Sep a member pasted
 * her invite link into the name box, and her account was named after it ("https://riverside.example.org/?i…" here). Every name
 * box on both apps (joining, the open door, a claim, asking to join, the profile, Settings) and every node route that
 * writes a name refuse the same two things, read here once:
 *
 *   - an invite: the code the invite step reads (invite-text.ts inviteCodeIn: a link's `invite=`, an `INV-xxxx-xxxx`
 *     or `BP-xxxx-xxxx` anywhere, a whole long `BP-` ticket), with or without its link;
 *   - a web address: a scheme (`https://`, any `x://`), `www.`, a host with a path, a host on a common ending (a
 *     community's `riverside.example.org`, `example.com`) or a bare IPv4 address.
 *
 * A name with a dot in it stays a name ("J.R. Smith", "St.Kilda", "Dr.Who"): a dot alone is no address. Names already
 * held are never changed (no conversion code): only a new name, or a change of one, is refused.
 */
import { inviteCodeIn } from './invite-text.js';
import { t, tn, word, type WordKey } from './words.js';

/**
 * A member's name, in characters, as a node keeps it (sweep B20, P28: the web said 20 and the phone 32). Read here, once,
 * by the node and by every name box on both apps; no screen or route writes a number of its own.
 *
 *   - MEMBER_NAME_MAX: the longest name a member gives themselves in their profile (engine/members.ts updateProfile
 *     keeps this many). Settings, the profile page and the profile wizard on both apps take this many, and say so.
 *   - JOIN_NAME_MAX: the longest name a join door keeps (an invite, an offline ticket, the open door, asking to join, a
 *     claim, the no-invite register). A door cuts a longer one there; the profile then takes up to MEMBER_NAME_MAX.
 *   - MEMBER_NAME_MIN: the shortest name either takes.
 *
 * Counted as the node counts them: a string's length after its outer spaces are trimmed.
 */
export const MEMBER_NAME_MAX = 32;
export const JOIN_NAME_MAX = 20;
export const MEMBER_NAME_MIN = 2;

/** The node's code for a refused name (with the sentence in `message`/`error`): an old app or a script reads it. */
export const CALLSIGN_LINK_CODE = 'callsign_link';

export const NAME_BOX_WORDS = {
    inviteLink: word('That looks like an invite link: it goes in the invite box, not your name.'),
    inviteCode: word('That looks like an invite code: it goes in the invite box, not your name.'),
    webLink: word('That looks like a web address: your name can’t be a link.'),
} as const;

/** What a name box held instead of a name: the keys of {@link NAME_BOX_WORDS}, so a screen says `t(NAME_BOX_WORDS[kind])`. */
export type NotAName = keyof typeof NAME_BOX_WORDS;

/** Endings a name never has after a dot, so a host on one reads as an address. Short on purpose: no `.me` or `.de`. */
const HOST_ENDINGS = 'com|org|net|io|app|dev|info|biz|xyz|site|online|link|au|nz|uk';

/**
 * How much of a name box's text {@link notANameIn} reads, after its leading spaces. That covers the longest name a node
 * keeps (32 characters), with room to spare for a whole Share message pasted into the box, in any language (its link,
 * code and community address, so a pasted invite is still found and moved). A node reads a name from a request body of
 * up to 2 MB, from anyone who may join, so no pattern ever reads more than this (review of #3122: a 150,000-character
 * name held one node's every request for 11.9 s). A node keeps at most 32 characters of a name, from its first one or
 * from after its leading spaces, so what it keeps lies within what was read. Asking to join also drops control
 * characters and runs of spaces from inside a name, so it reads the name it keeps again (routes/knocks.ts).
 */
export const NAME_BOX_READ_CHARS = 2000;

/**
 * What makes text an address rather than a name (see the header). Read case-insensitively. Every part reads a bounded
 * number of characters from where it starts, so the time grows with the text's length, never its square. A scheme is
 * read for at most 32 characters, where an unbounded one read each run of letters to its end from every letter in it.
 * A longer scheme is still found, by its last 32 characters, as every start is tried.
 */
const WEB_ADDRESS = new RegExp([
    String.raw`[a-z][a-z0-9+.-]{0,31}:\/\/`,
    String.raw`(?:^|[^a-z0-9])www\.`,
    String.raw`[a-z0-9-]\.[a-z]{2,}(?::\d{1,5})?\/`,
    String.raw`[a-z0-9-]\.(?:${HOST_ENDINGS})(?![a-z0-9])`,
    String.raw`(?:^|[^0-9.])\d{1,3}(?:\.\d{1,3}){3}(?![0-9])`,
].join('|'), 'i');

/** Whether `text` has a web address in it, read whole: in time that grows with its length (a name box cuts it first). */
export function hasWebAddress(text: string): boolean {
    return WEB_ADDRESS.test(text);
}

/**
 * Whether `raw` holds an invite or a web address instead of a name, and which; null for a name (or nothing typed). Reads
 * its first {@link NAME_BOX_READ_CHARS} characters after any leading spaces, so a huge paste or request costs no more
 * than that.
 */
export function notANameIn(raw: string | null | undefined): NotAName | null {
    const text = String(raw ?? '').trimStart().slice(0, NAME_BOX_READ_CHARS);
    if (!text.trim()) return null;
    const address = hasWebAddress(text);
    if (inviteCodeIn(text) !== null) return address ? 'inviteLink' : 'inviteCode';
    return address ? 'webLink' : null;
}

/** The English sentence for what {@link notANameIn} found: the node's `word()`, translated on its way out. */
export function notANameWords(kind: NotAName): WordKey {
    return NAME_BOX_WORDS[kind];
}

/** The one line a name box shows when `raw` is no name, in the reader's language; null when it is a name. */
export function notANameLine(raw: string | null | undefined): string | null {
    const kind = notANameIn(raw);
    return kind ? t(NAME_BOX_WORDS[kind]) : null;
}

/**
 * The text to move into the invite box when a name box was given an invite (the paste as it came, for the invite box's
 * own reading: its code and the community it names), else null. A web address with no invite in it stays where it was,
 * refused.
 */
export function inviteForInviteBox(raw: string | null | undefined): string | null {
    const kind = notANameIn(raw);
    return kind === 'inviteLink' || kind === 'inviteCode' ? String(raw ?? '').trim() : null;
}

/**
 * Whether the community says a typed name is free, as a profile name box asks it while the member types (debounced):
 * 'checking' while it is asked, 'unknown' when it could not answer (offline, busy, an older node).
 */
export type NameAvailability = 'checking' | 'available' | 'taken' | 'unknown';

/** What the node refuses in a member's new name, before anyone else's names are looked at; null when it takes it. */
export type MemberNameProblem = 'tooShort' | 'tooLong' | NotAName;

/**
 * What a node refuses in `raw` as a member's new profile name (engine/members.ts updateProfile, in its order): too short,
 * an invite or a web address (notANameIn: a pasted invite link is said as one, not as too long), or too long
 * (MEMBER_NAME_MAX). Null when it would take it, unless another member holds it, which only the community can say.
 */
export function memberNameProblem(raw: string | null | undefined): MemberNameProblem | null {
    const name = String(raw ?? '').trim();
    if (name.length < MEMBER_NAME_MIN) return 'tooShort';
    const notAName = notANameIn(name);
    if (notAName) return notAName;
    return name.length > MEMBER_NAME_MAX ? 'tooLong' : null;
}

/** The line under a profile name box: what it says, how it reads, and whether Save waits on it. */
export interface MemberNameLine {
    text: string;
    /** ok: the name is free. quiet: being checked. refused: the node would refuse it. */
    tone: 'ok' | 'quiet' | 'refused';
    /** True only where the node would refuse the save: never while a check is out or could not answer. */
    blocksSave: boolean;
}

/**
 * The one line under a member's profile name box as they type, the same on both apps (sweep B20). `held` is the name
 * the community holds for them: left as it is, nothing is said, nothing is checked and nothing waits (a save sends no
 * name then). Otherwise what the node would refuse is said first, then what the community answered about the name:
 * checking, free or taken. A check that is out, or that could not answer, never holds back a save the node would take.
 */
export function memberNameLine(raw: string | null | undefined, held: string | null | undefined, availability: NameAvailability | null): MemberNameLine | null {
    const name = String(raw ?? '').trim();
    if (name === String(held ?? '').trim()) return null;
    const problem = memberNameProblem(name);
    // The node's own sentence for it (routes/community.ts /api/profile/update): MEMBER_NAME_MIN is 2.
    if (problem === 'tooShort') return { text: t('Your name needs at least 2 characters.'), tone: 'refused', blocksSave: true };
    if (problem === 'tooLong') return { text: tn(MEMBER_NAME_MAX, 'Please keep your name to {n} character.', 'Please keep your name to {n} characters.'), tone: 'refused', blocksSave: true };
    if (problem) return { text: t(NAME_BOX_WORDS[problem]), tone: 'refused', blocksSave: true };
    if (availability === 'checking') return { text: t('Checking availability…'), tone: 'quiet', blocksSave: false };
    if (availability === 'available') return { text: t('✓ Available on this community'), tone: 'ok', blocksSave: false };
    if (availability === 'taken') return { text: t('That name is already taken on this community. Try another.'), tone: 'refused', blocksSave: true };
    return null;
}

/**
 * Whether a typed name is worth asking the community about: changed from the one held and nothing the node would refuse
 * in it anyway. A profile name box asks only then, so the line never says "checking" over a refusal.
 */
export function memberNameToCheck(raw: string | null | undefined, held: string | null | undefined): string | null {
    const name = String(raw ?? '').trim();
    if (name === String(held ?? '').trim() || memberNameProblem(name)) return null;
    return name;
}

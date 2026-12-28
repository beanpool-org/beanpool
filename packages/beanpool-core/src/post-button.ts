/**
 * The words on the Offer / Need form's button, on the phone and the web (DESIGN-market-small-screens-2612 §5.3): one rule, so
 * both say the same. It names the first thing still missing, in the order of the form, top to bottom: the title, the category,
 * the description, a photo, the place, the price. With nothing missing it says Post Offer or Post Need, and which group it is
 * for when it is for one, so the last thing read before the tap is who sees it (§5.4).
 *
 * Each app says what is missing its own way (which posts need a photo, whether there is a price here); the order and the words
 * are only here.
 */
import { t, word, type WordKey } from './words.js';

export type PostField = 'title' | 'category' | 'description' | 'photos' | 'location' | 'price';

export interface PostButtonState {
    type: 'offer' | 'need';
    title: string;
    /** The category picked; '' while none is. */
    category: string;
    description: string;
    /** A photo is required and there is none. */
    photoMissing: boolean;
    hasLocation: boolean;
    /** A price is asked here and the box is empty; false where there are no Beans. */
    priceMissing: boolean;
    posting: boolean;
    /** The group the post is for, as its name is shown; none for Everyone. */
    groupName?: string | null;
}

/** The form's order, top to bottom, with what the button says while each is the first thing missing. */
const ASKS: ReadonlyArray<{ field: PostField; words: WordKey; missing: (s: PostButtonState) => boolean }> = [
    { field: 'title', words: word('Add a title'), missing: (s) => !s.title.trim() },
    { field: 'category', words: word('Pick a category'), missing: (s) => !s.category },
    { field: 'description', words: word('Add a description'), missing: (s) => !s.description.trim() },
    { field: 'photos', words: word('Add a photo'), missing: (s) => s.photoMissing },
    { field: 'location', words: word('Say where'), missing: (s) => !s.hasLocation },
    { field: 'price', words: word('Set a price'), missing: (s) => s.priceMissing },
];

/**
 * The button: its words in the member's language, the first thing missing (where a tap should take the member), and whether
 * the post can't go yet (something is missing, or it is going).
 */
export function postButton(s: PostButtonState): { label: string; missing: PostField | null; disabled: boolean } {
    const first = ASKS.find((a) => a.missing(s));
    const label = s.posting ? t('Posting...')
        : first ? t(first.words)
        : s.groupName ? (s.type === 'offer' ? t('Post Offer to {group}', { group: s.groupName }) : t('Post Need to {group}', { group: s.groupName }))
        : s.type === 'offer' ? t('Post Offer') : t('Post Need');
    return { label, missing: first?.field ?? null, disabled: s.posting || !!first };
}

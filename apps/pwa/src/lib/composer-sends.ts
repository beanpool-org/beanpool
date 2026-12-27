/**
 * The Map composer's posts on their way to the node, and the one rule for a post that lands after the member left the form
 * (review of #3536, finding 2): a post that went up is never offered back, and never sent twice while it is still going.
 *
 * Held here and not in the page: a door on another tab unmounts pages/MapPage.tsx, and the page mounted next has the kept
 * post (lib/composer-draft.ts) in its form while the first page's send is still out. So, whichever page is up when the
 * answer comes: the kept post goes if it holds the words that were sent, and the page is told, to empty its form if it holds
 * them. Words changed since are the member's own, and stay.
 *
 * And the other end (second review, finding 1): a post that failed after its form was left is silent only where its words are
 * kept. An Offer or a Need kept in this browser is offered back. Any other (a poll, an event, a post for a group over a kept
 * one) is held only by the page that sent it, while that page's form has it: the moment it doesn't, the member is told, on
 * whatever screen they are on.
 */
import { dropComposerPost, readComposerPost, type KeptPost } from './composer-draft';

/** A post's words as typed. `own`: what only its kind has (a poll's options; an event's times, place, note and link). */
export interface PostWords {
    kind: 'offer' | 'need' | 'poll' | 'event';
    title: string;
    description: string;
    own: string[];
}

/**
 * Whether a form holds the words that were sent. Under another kind (the title carries over when the kind is changed) it
 * does while nothing of the new kind's own has been written.
 */
export function sameWords(sent: PostWords, now: PostWords): boolean {
    if (sent.title.trim() !== now.title.trim() || sent.description.trim() !== now.description.trim()) return false;
    const own = now.own.map(w => w.trim());
    if (sent.kind !== now.kind) return own.every(w => !w);
    return own.length === sent.own.length && own.every((w, i) => w === sent.own[i].trim());
}

/** A kept post's words, in the same shape: an Offer and a Need have none of their own. */
export const keptWords = (post: KeptPost): PostWords => ({ kind: post.type, title: post.title, description: post.description, own: [] });

interface Send { author: string; words: PostWords }
/** Whether the page a post was sent from still has these words in its form, open or put away. False once it has gone. */
type Held = (words: PostWords) => boolean;
type Told = (author: string, landed: PostWords | null) => void;

const out = new Set<Send>();
const pages = new Set<Told>();
/** Posts that failed after their form was left, their words still in that form, and what the member is told if it lets them go. */
const untold = new Set<Send & { held: Held; say: () => void }>();
const tell = (author: string, landed: PostWords | null) => [...pages].forEach(page => page(author, landed));

/** An Offer or a Need is kept in this browser as it is written (lib/composer-draft.ts); a poll and an event never are. */
function keptHere({ author, words }: Send): boolean {
    const kept = words.kind === 'offer' || words.kind === 'need' ? readComposerPost(author) : null;
    return !!kept && sameWords(words, keptWords(kept));
}

/** Each failed post whose words are kept nowhere now is said, once. */
function sayWhatIsLost(): void {
    [...untold].forEach(post => {
        const kept = keptHere(post);
        if (!kept && post.held(post.words)) return;
        untold.delete(post);
        if (!kept) post.say();
    });
}

/**
 * The page's form as it is drawn: `shown`, the words open in front of the member, or null. A failed post they see there again,
 * under its own kind, is theirs to send or leave, and is not said. Called with null as the page goes, too: what only its form
 * held goes with it.
 */
export function formDrawn(shown: PostWords | null): void {
    if (shown) [...untold].forEach(post => { if (post.words.kind === shown.kind && sameWords(post.words, shown)) untold.delete(post); });
    sayWhatIsLost();
}

/**
 * A post goes out. `landed`: the node has it. `failed`: it doesn't, or no answer came, and the member has left the form: `say`
 * tells them, now or when its words go, unless they are kept. `over`: the send has ended, whichever way (after either, nothing).
 */
export function postGoesOut(author: string, words: PostWords, held: Held): { landed: () => void; failed: (say: () => void) => void; over: () => void } {
    const send = { author, words };
    out.add(send);
    tell(author, null);
    return {
        landed: () => {
            if (!out.delete(send)) return;
            const kept = readComposerPost(author);
            if (kept && sameWords(words, keptWords(kept))) dropComposerPost(author);
            tell(author, words);
        },
        failed: (say) => {
            if (!out.delete(send)) return;
            untold.add({ ...send, held, say });
            tell(author, null);
            sayWhatIsLost();
        },
        over: () => { if (out.delete(send)) tell(author, null); },
    };
}

/** Whether these words are on their way now: the button that would send them waits for the answer. */
export function stillSending(author: string, words: PostWords): boolean {
    return [...out].some(send => send.author === author && sameWords(send.words, words));
}

/** Tells the page of every send that starts or ends, with the words of one that landed. Returns the way to stop. */
export function watchSends(page: Told): () => void {
    pages.add(page);
    return () => { pages.delete(page); };
}

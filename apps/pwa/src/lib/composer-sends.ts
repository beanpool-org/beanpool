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
 * kept in this browser: an Offer or a Need there is offered back, with who it was for. Any other (a poll, an event, a post for
 * a group over a kept one) is held only in the memory of the page that sent it, which a reload empties without a word, so the
 * member is told the moment it fails, on whatever screen they are on. Its words stay in that page's form while the Map is open.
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
type Told = (author: string, landed: PostWords | null) => void;

const out = new Set<Send>();
const pages = new Set<Told>();
const tell = (author: string, landed: PostWords | null) => [...pages].forEach(page => page(author, landed));

/** An Offer or a Need is kept in this browser as it is written (lib/composer-draft.ts); a poll and an event never are. */
function keptHere({ author, words }: Send): boolean {
    const kept = words.kind === 'offer' || words.kind === 'need' ? readComposerPost(author) : null;
    return !!kept && sameWords(words, keptWords(kept));
}

/**
 * A post goes out. `landed`: the node has it. `failed`: it doesn't, or no answer came, and the member has left the form: `say`
 * tells them, there and then, unless its words are kept. `over`: the send has ended, whichever way (after either, nothing).
 */
export function postGoesOut(author: string, words: PostWords): { landed: () => void; failed: (say: () => void) => void; over: () => void } {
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
            tell(author, null); // the page writes what is still waiting to be kept, before it is read here
            if (!keptHere(send)) say();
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

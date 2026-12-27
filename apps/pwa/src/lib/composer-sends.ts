/**
 * The Map composer's posts on their way to the node, and the one rule for a post that lands after the member left the form
 * (review of #3536, finding 2): a post that went up is never offered back, and never sent twice while it is still going.
 *
 * Held here and not in the page: a door on another tab unmounts pages/MapPage.tsx, and the page mounted next has the kept
 * post (lib/composer-draft.ts) in its form while the first page's send is still out. So, whichever page is up when the
 * answer comes: the kept post goes if it holds the words that were sent, and the page is told, to empty its form if it holds
 * them. Words changed since are the member's own, and stay.
 */
import { dropComposerPost, readComposerPost } from './composer-draft';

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

interface Send { author: string; words: PostWords }
type Told = (author: string, landed: PostWords | null) => void;

const out = new Set<Send>();
const pages = new Set<Told>();
const tell = (author: string, landed: PostWords | null) => [...pages].forEach(page => page(author, landed));

/** A post goes out. `landed`: the node has it. `over`: the send has ended, whichever way (after `landed`, nothing more). */
export function postGoesOut(author: string, words: PostWords): { landed: () => void; over: () => void } {
    const send = { author, words };
    out.add(send);
    tell(author, null);
    return {
        landed: () => {
            if (!out.delete(send)) return;
            const kept = readComposerPost(author);
            if (kept && sameWords(words, { kind: kept.type, title: kept.title, description: kept.description, own: [] })) dropComposerPost(author);
            tell(author, words);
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

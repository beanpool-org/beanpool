/**
 * The Pulse draws at most three posts in a row from one person (Marty, 28 Dec 2026: one member's 15 posts made the page "the
 * Damo-show"). The rest of that run fold into one row, "12 more from Damo", which opens them in place and closes them again.
 * Both apps draw from this one function, over the list they are about to draw (a category chip's list folds by itself).
 *
 * The feed's order is untouched and nothing is dropped: every post given is in a row, or in a fold's `hidden`.
 *
 * - A **run** is posts next to each other with the same `ownerPubkey` (the key, never the name), whatever their platform.
 *   Another member's post ends it, and so does a Local knowledge card (it has no owner).
 * - A finished run of up to four is drawn whole: a fold that hides one post saves nothing.
 * - A run at the end of the loaded list, with more pages to come, may go on. It folds from four (so a post already drawn is
 *   never folded away when the next page lands) and its row says no number: "More from Damo".
 * - What is open is kept by post ids, not by the row: a refresh that puts newer posts on top of a run, or a later page that
 *   adds to it, still finds an id it knows, so the fold stays open.
 */

import { t, tn } from './words.js';

/** A letter of the Hebrew or Arabic script, its presentation forms included. */
const RTL_LETTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;

/** How many posts in a row one person shows before the rest fold. */
export const PULSE_RUN_SHOWN = 3;

export interface PulseFoldable {
    id: string;
    ownerPubkey?: string | null;
    source?: string | null;
}

export interface PulseFold<T> {
    /** The row's list key: the run's first post, so it holds while later pages add to the run. */
    key: string;
    ownerPubkey: string;
    /** The run's first post: whose picture and name the row shows. */
    first: T;
    /** The posts the row stands for, in the feed's order. */
    hidden: T[];
    /** Every post of the run, shown and hidden. */
    runIds: string[];
    /** The run reaches the end of what is loaded and there are more pages: how many it holds isn't known yet. */
    more: boolean;
    open: boolean;
}

export type PulseFoldRow<T> = { kind: 'item'; item: T } | { kind: 'fold'; fold: PulseFold<T> };

/** The folds the member has opened: the post ids of each. */
export type PulseOpenFolds = ReadonlyArray<ReadonlySet<string>>;

/** Whose run a post belongs to, or null for what belongs to nobody's (a Local knowledge card). */
function runOwner(item: PulseFoldable): string | null {
    if (item.source === 'knowledge') return null;
    return item.ownerPubkey || null;
}

export function pulseFoldRows<T extends PulseFoldable>(
    items: readonly T[],
    { open = [], hasMore = false }: { open?: PulseOpenFolds; hasMore?: boolean } = {},
): PulseFoldRow<T>[] {
    const rows: PulseFoldRow<T>[] = [];
    let start = 0;
    while (start < items.length) {
        const owner = runOwner(items[start]);
        let end = start + 1;
        while (owner && end < items.length && runOwner(items[end]) === owner) end++;
        const run = items.slice(start, end);
        start = end;

        const more = hasMore && end === items.length;
        if (!owner || run.length <= PULSE_RUN_SHOWN + (more ? 0 : 1)) {
            for (const item of run) rows.push({ kind: 'item', item });
            continue;
        }
        const runIds = run.map((i) => i.id);
        const fold: PulseFold<T> = {
            key: `fold:${run[0].id}`,
            ownerPubkey: owner,
            first: run[0],
            hidden: run.slice(PULSE_RUN_SHOWN),
            runIds,
            more,
            open: open.some((ids) => runIds.some((id) => ids.has(id))),
        };
        for (const item of run.slice(0, PULSE_RUN_SHOWN)) rows.push({ kind: 'item', item });
        rows.push({ kind: 'fold', fold });
        if (fold.open) for (const item of fold.hidden) rows.push({ kind: 'item', item });
    }
    return rows;
}

/** A tap on a fold's row: an open one closes, a closed one opens. */
export function togglePulseFold<T>(open: PulseOpenFolds, fold: PulseFold<T>): PulseOpenFolds {
    return fold.open
        ? open.filter((ids) => !fold.runIds.some((id) => ids.has(id)))
        : [...open, new Set(fold.runIds)];
}

/** The closed fold hiding a post, or null when the post is drawn or isn't in the list: what a tap on that post elsewhere opens. */
export function pulseFoldHiding<T extends PulseFoldable>(rows: readonly PulseFoldRow<T>[], id: string): PulseFold<T> | null {
    for (const row of rows) {
        if (row.kind === 'fold' && !row.fold.open && row.fold.hidden.some((i) => i.id === id)) return row.fold;
    }
    return null;
}

/**
 * The list ends in a closed fold whose run may go on: the next page may add nothing to what is drawn, so the list's end never
 * moves and a scroll can't be what asks for it. The screen asks for the next page itself, until something new shows or the
 * pages run out.
 */
export function pulseFoldAwaitsNextPage<T>(rows: readonly PulseFoldRow<T>[]): boolean {
    const last = rows[rows.length - 1];
    return last?.kind === 'fold' && !last.fold.open && last.fold.more;
}

/**
 * The fold row's words: the whole line for a screen reader, and the same line cut at the name, so a long name can be shortened
 * on screen with the number still showing wherever the language puts it. A number only when it is the whole run's.
 *
 * `rtl`: the sentence is written right to left (Arabic, Persian, Urdu), so the screens draw `before` at the right, then the name,
 * then `after`. Both apps lay everything out left to right, and three pieces laid that way read "Ahmad others from 12". Told
 * from the sentence itself, not the language: an English sentence shown for want of a translation still goes left to right.
 */
export function pulseFoldWords<T>(fold: PulseFold<T>, name: string): { line: string; before: string; name: string; after: string; rtl: boolean } {
    const NAME = '\u0000';
    const template = fold.more
        ? t('More from {name}', { name: NAME })
        : tn(fold.hidden.length, '{n} more from {name}', '{n} more from {name}', { name: NAME });
    const at = template.indexOf(NAME);
    const before = at < 0 ? template : template.slice(0, at);
    const after = at < 0 ? '' : template.slice(at + NAME.length);
    return { line: before + name + after, before, name, after, rtl: RTL_LETTER.test(before + after) };
}

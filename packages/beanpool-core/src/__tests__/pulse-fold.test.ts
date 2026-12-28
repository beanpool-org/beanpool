/**
 * The Pulse draws at most three posts in a row from one person; the rest of the run fold into one row (Marty, 28 Dec 2026).
 * The table: what is drawn for a run of each length, runs that are interrupted, a run over several pages, and what stays open.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    pulseFoldAwaitsNextPage, pulseFoldHiding, pulseFoldRows, pulseFoldWords, togglePulseFold,
    type PulseFoldRow, type PulseOpenFolds,
} from '../pulse-fold.js';
import { mergePulseFeedPages } from '../pulse-knowledge-card.js';
import { pseudoLocalise, setLanguage } from '../words.js';

interface Post { id: string; ownerPubkey: string; source?: string; callsign?: string; platform?: string }

/** `n` posts by one key, ids `<key>1` … `<key>n`, newest first. */
const by = (key: string, n: number, from = 1): Post[] =>
    Array.from({ length: n }, (_, i) => ({ id: `${key}${from + i}`, ownerPubkey: `key-${key}` }));
const knowledge: Post = { id: 'know_2026-12-28', ownerPubkey: '', source: 'knowledge' };

/** What is drawn, as words: a post's id, or `+<hidden>` for a finished fold, `+?` for one that may go on; `^` when open. */
const drawn = (rows: PulseFoldRow<Post>[]): string =>
    rows.map((r) => (r.kind === 'item' ? r.item.id : `${r.fold.more ? '+?' : `+${r.fold.hidden.length}`}${r.fold.open ? '^' : ''}`)).join(' ');
const folds = (rows: PulseFoldRow<Post>[]) => rows.flatMap((r) => (r.kind === 'fold' ? [r.fold] : []));

describe('a finished list: what is drawn for each run', () => {
    const table: Array<[string, Post[], string]> = [
        ['no posts', [], ''],
        ['one in a row', by('a', 1), 'a1'],
        ['three in a row', by('a', 3), 'a1 a2 a3'],
        ['four in a row are all drawn: a fold of one saves nothing', by('a', 4), 'a1 a2 a3 a4'],
        ['five in a row', by('a', 5), 'a1 a2 a3 +2'],
        ['fifteen in a row', by('a', 15), 'a1 a2 a3 +12'],
        ['two people taking turns', [...by('a', 1), ...by('b', 1), ...by('a', 1, 2), ...by('b', 1, 2), ...by('a', 1, 3), ...by('b', 1, 3)], 'a1 b1 a2 b2 a3 b3'],
        ['another person ends a run', [...by('a', 3), ...by('b', 1), ...by('a', 3, 4)], 'a1 a2 a3 b1 a4 a5 a6'],
        ['two long runs, each folded on its own', [...by('a', 5), ...by('b', 6)], 'a1 a2 a3 +2 b1 b2 b3 +3'],
        ['a knowledge card between ends the run', [...by('a', 3), knowledge, ...by('a', 3, 4)], 'a1 a2 a3 know_2026-12-28 a4 a5 a6'],
        ['a knowledge card is never folded, whatever follows it', [knowledge, ...by('a', 5)], 'know_2026-12-28 a1 a2 a3 +2'],
        ['across platforms is one run', by('a', 5).map((p, i) => ({ ...p, platform: i % 2 ? 'youtube' : 'tiktok' })), 'a1 a2 a3 +2'],
        ['the same name on two keys is two people', [...by('a', 3), ...by('b', 3)].map((p) => ({ ...p, callsign: 'Damo' })), 'a1 a2 a3 b1 b2 b3'],
    ];
    it.each(table)('%s', (_name, items, expected) => {
        expect(drawn(pulseFoldRows(items))).toBe(expected);
    });

    it('drops and reorders nothing: opened, every post is there once, in the order given', () => {
        for (const [, items] of table) {
            let open: PulseOpenFolds = [];
            for (const fold of folds(pulseFoldRows(items))) open = togglePulseFold(open, fold);
            const ids = pulseFoldRows(items, { open }).flatMap((r) => (r.kind === 'item' ? [r.item.id] : []));
            expect(ids).toEqual(items.map((i) => i.id));
        }
    });
});

describe('a list with more pages to come', () => {
    const table: Array<[string, Post[], string]> = [
        ['three at the end: nothing to fold yet', by('a', 3), 'a1 a2 a3'],
        ['four at the end may be more: folded, with no number', by('a', 4), 'a1 a2 a3 +?'],
        ['fifteen at the end', by('a', 15), 'a1 a2 a3 +?'],
        ['a run that another person has ended has its number', [...by('a', 6), ...by('b', 1)], 'a1 a2 a3 +3 b1'],
        ['four that another person has ended are all drawn', [...by('a', 4), ...by('b', 1)], 'a1 a2 a3 a4 b1'],
    ];
    it.each(table)('%s', (_name, items, expected) => {
        expect(drawn(pulseFoldRows(items, { hasMore: true }))).toBe(expected);
    });

    it('a post drawn before the next page landed is still drawn after it', () => {
        for (let first = 1; first <= 8; first++) {
            const before = pulseFoldRows(by('a', first), { hasMore: true }).flatMap((r) => (r.kind === 'item' ? [r.item.id] : []));
            for (let next = 0; next <= 5; next++) {
                for (const hasMore of [true, false]) {
                    const after = pulseFoldRows(by('a', first + next), { hasMore }).flatMap((r) => (r.kind === 'item' ? [r.item.id] : []));
                    expect(after).toEqual(expect.arrayContaining(before));
                }
            }
        }
    });

    it('a run over three pages: one row, the same key, its number at the end, and it stays open', () => {
        const pages = [by('a', 5), by('a', 5, 6), [...by('a', 2, 11), ...by('b', 1)]];
        let shown: Post[] = mergePulseFeedPages<Post>([], pages[0]);
        let rows = pulseFoldRows(shown, { hasMore: true });
        const key = folds(rows)[0].key;
        expect(drawn(rows)).toBe('a1 a2 a3 +?');
        // The page is all folded, and the list's end is the fold: the screen has to ask for the next one itself.
        expect(pulseFoldAwaitsNextPage(rows)).toBe(true);

        shown = mergePulseFeedPages(shown, pages[1]);
        rows = pulseFoldRows(shown, { hasMore: true });
        expect(drawn(rows)).toBe('a1 a2 a3 +?');
        expect(folds(rows)[0].key).toBe(key);
        expect(pulseFoldAwaitsNextPage(rows)).toBe(true);

        shown = mergePulseFeedPages(shown, pages[2]);
        rows = pulseFoldRows(shown, { hasMore: false });
        expect(drawn(rows)).toBe('a1 a2 a3 +9 b1');
        expect(folds(rows)[0].key).toBe(key);
        expect(pulseFoldAwaitsNextPage(rows)).toBe(false);

        // Opened after page one, it is still open after pages two and three.
        const open = togglePulseFold([], folds(pulseFoldRows(pages[0], { hasMore: true }))[0]);
        expect(drawn(pulseFoldRows(shown.slice(0, 10), { open, hasMore: true }))).toBe('a1 a2 a3 +?^ a4 a5 a6 a7 a8 a9 a10');
        expect(drawn(pulseFoldRows(shown, { open }))).toBe('a1 a2 a3 +9^ a4 a5 a6 a7 a8 a9 a10 a11 a12 b1');
    });

    it('an opened fold does not ask for pages by itself: its end moves as they land', () => {
        const open = togglePulseFold([], folds(pulseFoldRows(by('a', 5), { hasMore: true }))[0]);
        expect(pulseFoldAwaitsNextPage(pulseFoldRows(by('a', 5), { open, hasMore: true }))).toBe(false);
        expect(pulseFoldAwaitsNextPage(pulseFoldRows(by('a', 3), { hasMore: true }))).toBe(false);
    });
});

describe('opening and closing', () => {
    it('a tap opens, a second tap closes', () => {
        const items = [...by('a', 6), ...by('b', 1)];
        const open = togglePulseFold([], folds(pulseFoldRows(items))[0]);
        expect(drawn(pulseFoldRows(items, { open }))).toBe('a1 a2 a3 +3^ a4 a5 a6 b1');
        const closed = togglePulseFold(open, folds(pulseFoldRows(items, { open }))[0]);
        expect(drawn(pulseFoldRows(items, { open: closed }))).toBe('a1 a2 a3 +3 b1');
    });

    it('stays open when a refresh puts newer posts on top of the run', () => {
        const open = togglePulseFold([], folds(pulseFoldRows(by('a', 6)))[0]);
        const refreshed = [...by('a', 2, 20), ...by('a', 6)];
        expect(drawn(pulseFoldRows(refreshed, { open }))).toBe('a20 a21 a1 +5^ a2 a3 a4 a5 a6');
    });

    it('one person\'s two runs open each on their own', () => {
        const items = [...by('a', 5), ...by('b', 1), ...by('a', 5, 6)];
        const open = togglePulseFold([], folds(pulseFoldRows(items))[1]);
        expect(drawn(pulseFoldRows(items, { open }))).toBe('a1 a2 a3 +2 b1 a6 a7 a8 +2^ a9 a10');
    });

    it('closing one that opened across a refresh leaves it closed when an older page lands', () => {
        const open = togglePulseFold([], folds(pulseFoldRows(by('a', 10)))[0]);
        // The refresh keeps only the first page; closing then must forget the ids of the page not yet read again.
        const closed = togglePulseFold(open, folds(pulseFoldRows(by('a', 5), { open, hasMore: true }))[0]);
        expect(drawn(pulseFoldRows(by('a', 10), { open: closed }))).toBe('a1 a2 a3 +7');
    });
});

describe('pulseFoldHiding: a post reached from elsewhere', () => {
    const items = [...by('a', 6), ...by('b', 1)];
    it('the closed fold that hides it', () => {
        const rows = pulseFoldRows(items);
        expect(pulseFoldHiding(rows, 'a5')?.hidden.map((i) => i.id)).toEqual(['a4', 'a5', 'a6']);
    });
    it('none for a post that is drawn, one already open, or one not in the list', () => {
        const rows = pulseFoldRows(items);
        expect(pulseFoldHiding(rows, 'a2')).toBeNull();
        expect(pulseFoldHiding(rows, 'b1')).toBeNull();
        expect(pulseFoldHiding(rows, 'zz')).toBeNull();
        const open = togglePulseFold([], folds(rows)[0]);
        expect(pulseFoldHiding(pulseFoldRows(items, { open }), 'a5')).toBeNull();
    });
});

describe('pulseFoldWords', () => {
    const fold = (n: number, hasMore = false) => folds(pulseFoldRows(by('a', n), { hasMore }))[0];

    it('the number of posts folded, when the run is finished', () => {
        setLanguage('en');
        expect(pulseFoldWords(fold(15), 'Damo')).toEqual({ line: '12 more from Damo', before: '12 more from ', name: 'Damo', after: '', rtl: false });
        expect(pulseFoldWords(fold(5), 'Damo').line).toBe('2 more from Damo');
    });

    it('no number while the run may go on', () => {
        setLanguage('en');
        expect(pulseFoldWords(fold(15, true), 'Damo').line).toBe('More from Damo');
    });

    it('a name is written as it is, braces and all', () => {
        setLanguage('en');
        expect(pulseFoldWords(fold(5), '{n} {name}').line).toBe('2 more from {n} {name}');
    });

    it('says when the sentence runs right to left, by the sentence and not the name', async () => {
        setLanguage('en');
        expect(pulseFoldWords(fold(5), '\u0623\u062D\u0645\u062F').rtl).toBe(false);
        try {
            for (const lang of ['ar', 'fa', 'ur', 'de', 'ja'] as const) {
                setLanguage(lang, [JSON.parse(readFileSync(new URL(`../../words/${lang}.json`, import.meta.url), 'utf8'))]);
                for (const more of [false, true]) expect(pulseFoldWords(fold(15, more), 'Damo').rtl, `${lang} ${more}`).toBe(['ar', 'fa', 'ur'].includes(lang));
            }
        } finally {
            setLanguage('en');
        }
    });

    it('goes through the words layer', () => {
        setLanguage('en');
        const en = pulseFoldWords(fold(5), 'Damo').line;
        try {
            setLanguage('xx');
            const xx = pulseFoldWords(fold(5), 'Damo');
            expect(xx.line).not.toBe(en);
            expect(xx.before + xx.name + xx.after).toBe(xx.line);
            expect(xx.line).toContain('Damo');
            expect(pseudoLocalise('a')).not.toBe('a');
        } finally {
            setLanguage('en');
        }
    });
});

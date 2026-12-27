/**
 * What a member hid stays hidden (bug + UX sweep, 23 Dec 2026, B7): every list of other members' posts the phone draws
 * from its own copy leaves out the people the member blocked, the Market's and the calendar's alike. Before this the
 * calendar drew a blocked member's events (P5): app/calendar.tsx filtered by status alone.
 *
 * One table: each list, each kind of post it shows, and each way an author can be blocked or not. Then a guard over the
 * screens that read the phone's copy of the posts (utils/db.ts getPosts), so a new list can't skip the rule unseen.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { DEFAULT_MARKET_FILTERS, feedPostVisible } from '../market-filters';
import { calendarEvents } from '../calendar-events';

const HOUR = 60 * 60 * 1000;
/** Wednesday 2026-09-16, 10:00 local. */
const NOW = new Date(2026, 8, 16, 10, 0, 0, 0).getTime();

function postBy(author: string, type: string): Record<string, unknown> {
    const base = { id: `${type}-${author}`, type, category: 'community', status: 'active', active: 1, author_pubkey: author, author_energy_cycled: 0 };
    return type === 'event'
        ? { ...base, event_start_at: new Date(NOW + 2 * HOUR).toISOString(), event_end_at: new Date(NOW + 4 * HOUR).toISOString() }
        : base;
}

/** Each list of posts on the phone, and whether it shows one post for a member with this blocked list. */
const LISTS: ReadonlyArray<{ list: string; types: readonly string[]; shows: (p: Record<string, unknown>, blocked: string[]) => boolean }> = [
    {
        list: 'Market feed',
        types: ['offer', 'need', 'event', 'poll'],
        shows: (p, blocked) => feedPostVisible(p, DEFAULT_MARKET_FILTERS, { blockedUsers: blocked, favCategories: [], nowMs: NOW }),
    },
    {
        list: 'Calendar',
        types: ['event'],
        shows: (p, blocked) => calendarEvents([p], blocked).length === 1,
    },
];

/** The author, the member's blocked list, and whether the post shows. */
const CASES: ReadonlyArray<{ name: string; author: string; blocked: string[]; shown: boolean }> = [
    { name: 'nobody blocked', author: 'key-ann', blocked: [], shown: true },
    { name: 'someone else blocked', author: 'key-ann', blocked: ['key-bob'], shown: true },
    { name: 'the author blocked', author: 'key-bob', blocked: ['key-bob'], shown: false },
    // A re-keyed person: blocklist.ts lists every key of theirs, and a post signed by the key before still goes.
    { name: 'the author blocked under their new key', author: 'key-bob-before', blocked: ['key-bob-now', 'key-bob-before'], shown: false },
];

describe('every list of posts on the phone leaves out the people the member blocked', () => {
    for (const { list, types, shows } of LISTS) {
        for (const type of types) {
            for (const c of CASES) {
                it(`${list}, ${type}: ${c.name} → ${c.shown ? 'shown' : 'hidden'}`, () => {
                    expect(shows(postBy(c.author, type), c.blocked)).toBe(c.shown);
                });
            }
        }
    }

    it('the calendar keeps its own rule otherwise: cancelled and switched-off events stay out, pending and completed show', () => {
        const ev = (extra: Record<string, unknown>) => ({ ...postBy('key-ann', 'event'), ...extra });
        expect(calendarEvents([ev({ status: 'cancelled' })], [])).toEqual([]);
        expect(calendarEvents([ev({ event_state: 'cancelled' })], [])).toEqual([]);
        expect(calendarEvents([ev({ active: 0 })], [])).toEqual([]);
        expect(calendarEvents([ev({ status: 'paused' })], [])).toEqual([]);
        expect(calendarEvents([ev({ type: 'offer' })], [])).toEqual([]);
        expect(calendarEvents([ev({ status: 'pending' }), ev({ status: 'completed' })], [])).toHaveLength(2);
        expect(calendarEvents(null, [])).toEqual([]);
    });
});

/**
 * The screens that read the phone's copy of the posts, and how each keeps the rule. A new one must say here how it does,
 * so no list skips it unseen.
 */
const READERS: Record<string, string> = {
    'app/(tabs)/market.tsx': 'feedPostVisible with the account\'s blocked list',
    'app/calendar.tsx': 'calendarEvents with the account\'s blocked list',
    // The member's own deals: a deal with someone they later blocked still has to be finished, so it stays.
    'components/MyDealsSheet.tsx': 'not a list of others\' posts: the member\'s own deals',
    // Protected (memory protected-header-and-map): a block filter there waits for Marty's word. Named in the PR (sweep B7).
    'app/(tabs)/projects.tsx': 'the count of open polls leaves blocked authors out (readOpenPolls, getBlockedUsers); enterprise-card-lines-render.test.ts',
    'app/(tabs)/map.tsx': 'OPEN: protected file, draws a blocked member\'s pins until it is allowed to filter',
};

describe('the screens that read the phone\'s posts', () => {
    const root = path.resolve(__dirname, '../..');
    function walk(dir: string): string[] {
        return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
            const full = path.join(dir, e.name);
            if (e.isDirectory()) return e.name === '__tests__' || e.name === 'node_modules' ? [] : walk(full);
            return /\.tsx?$/.test(e.name) ? [full] : [];
        });
    }

    it('are each listed with how they leave out blocked authors', () => {
        const readers = ['app', 'components']
            .flatMap(d => walk(path.join(root, d)))
            .filter(f => /\bgetPosts\(/.test(fs.readFileSync(f, 'utf-8')))
            .map(f => path.relative(root, f).split(path.sep).join('/'))
            .sort();
        expect(readers).toEqual(Object.keys(READERS).sort());
    });

    it('the Market and the calendar hand their rule the account\'s blocked list', () => {
        const market = fs.readFileSync(path.join(root, 'app/(tabs)/market.tsx'), 'utf-8');
        expect(market).toMatch(/getBlockedUsers\(\)/);
        expect(market).toMatch(/BLOCKLIST_UPDATED_EVENT/);
        const calendar = fs.readFileSync(path.join(root, 'app/calendar.tsx'), 'utf-8');
        expect(calendar).toMatch(/getBlockedUsers\(\)/);
        expect(calendar).toMatch(/BLOCKLIST_UPDATED_EVENT/);
        expect(calendar).toMatch(/calendarEvents\(rows, blocked\)/);
    });
});

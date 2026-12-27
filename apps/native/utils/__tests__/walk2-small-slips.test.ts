/**
 * The owed phone walk of 25 Dec 2026 ('Also seen' 1, 10, 11 and 12): one table per rule, each case the walk's or a sibling.
 *
 * - 11: an empty Market says "Try adjusting your filters" (and offers Clear All Filters) only when the member set a filter:
 *   the web's rule (MarketplacePage `marketFiltersOn`), so Events with its window on All says only its own line.
 * - 10 and its siblings: a one-line search box whose long placeholder is cut at 320 dp with 1.3× text gives it through
 *   wordsThatFit with a short last choice, never bare.
 * - 1: People → Community's search and sorts are the member list's own header, so they scroll away with it.
 * - 12: a request of the member's own with no line in it is no row in either of the phone's chat lists, nor the web's.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { DEFAULT_MARKET_FILTERS, marketFilterSet, type MarketFilterState } from '../market-filters';
import { textWidthDp, wordsThatFit } from '../words-that-fit';

const native = path.join(__dirname, '..', '..');
const read = (rel: string) => fs.readFileSync(path.join(native, rel), 'utf8');

describe('11: an empty Market names filters only when the member set one', () => {
    const at = (over: Partial<MarketFilterState>): MarketFilterState => ({ ...DEFAULT_MARKET_FILTERS, ...over });
    const cases: Array<[string, Partial<MarketFilterState>, boolean]> = [
        ['All, nothing set', {}, false],
        ['Events, window on All (the walk)', { type: 'events' }, false],
        ['For You alone', { type: 'for-you' }, false],
        ['Events, window on This week', { type: 'events', eventWindow: 'week' as MarketFilterState['eventWindow'] }, true],
        ['Offers alone (the web counts the tab)', { type: 'offers' }, true],
        ['Needs alone', { type: 'needs' }, true],
        ['Polls alone', { type: 'polls' }, true],
        ['All with a group', { groupId: 'g1' }, true],
        ['All with Beans only', { beansOnly: true }, true],
        ['All with a distance', { radiusKm: 5 }, true],
        ['All with New members', { newMembers: true }, true],
    ];
    it.each(cases)('%s', (_name, over, expected) => {
        expect(marketFilterSet(at(over))).toBe(expected);
    });

    it('the screen draws the line and Clear All Filters only under that rule', () => {
        const src = read('app/(tabs)/market.tsx');
        const line = src.indexOf("t('Try adjusting your filters to see more results.')");
        const guard = src.lastIndexOf('{filterSet && (', line);
        expect(line).toBeGreaterThan(0);
        expect(guard).toBeGreaterThan(0);
        // Nothing closes the guard between it and the line, and Clear All Filters sits inside it too.
        expect(src.slice(guard, line)).not.toMatch(/\)\}\s*\n/);
        const clear = src.indexOf("t('Clear All Filters')", line);
        expect(src.slice(line, clear)).not.toMatch(/\n\s{24}\)\}\n/);
    });
});

describe('10: long search placeholders fit their one line', () => {
    // Each long placeholder, its file, and the short words it falls back to.
    const boxes: Array<[string, string, string]> = [
        ['app/new-message.tsx', 'Search by callsign or public key...', 'Search'],
        ['app/(tabs)/people.tsx', '🔍 Search callsign or public key...', '🔍 Search'],
        ['components/PricingGuideModal.tsx', 'Search produce, services, trades...', 'Search'],
    ];
    it.each(boxes)('%s gives "%s" through wordsThatFit, never bare', (file, long, short) => {
        const src = read(file);
        expect(src).not.toContain(`placeholder={t('${long}')}`);
        expect(src).toContain(`wordsThatFit([t('${long}'), t('${short}')]`);
    });
    it.each(boxes)('%s: at 320 dp × 1.3 the long words would be cut and the short ones fit', (_file, long, short) => {
        // About 200 dp of room: 320 dp less the boxes' icons, padding and margins (the walk's phone).
        expect(textWidthDp(long, 15, 1.3)).toBeGreaterThan(200);
        expect(wordsThatFit([long, short], 200, 16, 1.3)).toBe(short);
        expect(wordsThatFit([long, short], 600, 16, 1)).toBe(long);
    });
});

describe('1: People → Community scrolls as one list', () => {
    it("the search and sorts are the member list's header, not held above it", () => {
        const src = read('app/(tabs)/people.tsx');
        const start = src.indexOf("{view === 'community' && (");
        const end = src.indexOf("{view === 'invites' && (");
        const pane = src.slice(start, end);
        const list = pane.indexOf('<FlatList');
        const header = pane.indexOf('ListHeaderComponent={', list);
        // The only search box in the pane is communityTop's, drawn in the member list's header (the credit list keeps it above).
        expect(pane).not.toContain('<TextInput');
        expect(pane.indexOf('{communityTop}', header)).toBeGreaterThan(header);
        expect(pane.slice(0, list)).toContain('<CreditList');
        // Each row's place counts the header, so a jump to a row lands on it.
        expect(pane).toContain('offset: LIST_PADDING_DP + memberHeaderHeight + MEMBER_ROW_HEIGHT * index');
    });
    it('the top is built only on Community: Friends and Invites never make its switch, box or sorts (review of #3463)', () => {
        // people-invites-names-boxes-render.test.ts draws Invites with a react-native that has no Switch: it holds this too.
        expect(read('app/(tabs)/people.tsx')).toContain("const communityTop = view !== 'community' ? null : (");
    });
});

describe("12: a cancelled request of the member's own is no row", () => {
    const readers: Array<[string, RegExp]> = [
        ["the phone's chat list (getConversations)", /!isRequestFor\(row\.request, myPubkey\)\s*\n\s*&& !isOwnEmptyRequest\(row\.request, myPubkey,/],
        ["the phone's held chats (getHeldConversations)", /rows\.filter\(\(row\) => !isOwnEmptyRequest\(row\.request, myPubkey, row\.timestamp != null\)\)/],
    ];
    it.each(readers)('%s leaves it out', (_name, pattern) => {
        expect(read('utils/db.ts')).toMatch(pattern);
    });
    it('the held chats read the request they are judged by', () => {
        expect(read('utils/db.ts')).toContain('c.type as convType, c.created_at as createdAt, c.request as request,');
    });
    it("the web's chat list leaves it out too", () => {
        const web = fs.readFileSync(path.join(native, '..', 'pwa', 'src', 'pages', 'MessagesPage.tsx'), 'utf8');
        // One function (listedChats) makes the list on the screen.
        expect(web).toMatch(/!isOwnEmptyRequest\(c\.request, me,/);
        expect(web).toContain('const listedConversations = listedChats(conversations, identity.publicKey);');
    });
});

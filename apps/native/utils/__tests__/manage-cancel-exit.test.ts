/**
 * Cancelling a project in its keepers' console (Manage) lands exactly where Manage was opened from (the owed phone walk of
 * 25 Dec 2026, Also seen 3: cancelled from Commons' "Manage ›", it landed on Home, because the console always went back two
 * screens as if the project's page were under it).
 *
 * The invariant: after a cancel, the member goes back past this console and every screen directly under it that shows the same
 * project (its page), and no further. One table: each door into Manage x the stack it leaves -> where the member lands.
 *
 * Fails before the fix: stepsPastGoneEnterprise did not exist, and the console called leaveScreen with a fixed { steps: 2 }
 * (the source row below), which lands the Commons, Home, Needs-you and deal rows one screen too far.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { leaveScreen, stepsPastGoneEnterprise, type StackScreen } from '../leave-screen';

const KEY = 'ent-cancelled';
const OTHER = 'ent-other';

/** A root Stack the way Expo Router keeps it: back pops the top, while there is one under it. */
function stackRouter(routes: StackScreen[]) {
    const stack = [...routes];
    let replaced: string | null = null;
    return {
        stack,
        get replaced() { return replaced; },
        canGoBack: () => stack.length > 1,
        back: () => { if (stack.length > 1) stack.pop(); },
        replace: (href: never) => { replaced = href as unknown as string; stack.splice(0, stack.length, { name: String(href) }); },
    };
}

const tabs = (tab: string): StackScreen => ({ name: '(tabs)', params: { screen: tab } });
const page = (key: string): StackScreen => ({ name: 'treasury-detail', params: { publicKey: key, name: 'Hall roof' } });
const manage = (key: string): StackScreen => ({ name: 'treasury-manage', params: { publicKey: key, name: 'Hall roof' } });

// [door, the stack with Manage on top, where the member lands (the top screen after the cancel)].
const DOORS: Array<[string, StackScreen[], StackScreen]> = [
    ["its page's Manage", [tabs('commons'), page(KEY), manage(KEY)], tabs('commons')],
    ["its page's Manage, the page opened from Home", [tabs('index'), page(KEY), manage(KEY)], tabs('index')],
    ["Commons' Manage › (YoursEnterpriseRow)", [tabs('commons'), manage(KEY)], tabs('commons')],
    ["Home's Manage door (HomeCardBodies)", [tabs('index'), manage(KEY)], tabs('index')],
    ['a Needs-you row on Home', [tabs('index'), manage(KEY)], tabs('index')],
    ["a deal's Release Payment", [tabs('market'), { name: 'post/[id]', params: { id: 'p1' } }, manage(KEY)], { name: 'post/[id]', params: { id: 'p1' } }],
    ["another project's page, then this one's Manage pill", [tabs('commons'), page(OTHER), manage(KEY)], page(OTHER)],
    ['its page, opened by its id param', [tabs('commons'), { name: 'treasury-detail', params: { id: KEY } }, manage(KEY)], tabs('commons')],
    ['its page twice over (a link opened it again)', [tabs('commons'), page(KEY), page(KEY), manage(KEY)], tabs('commons')],
];

describe('cancelling a project in Manage lands where Manage was opened from', () => {
    for (const [door, routes, lands] of DOORS) {
        it(door, () => {
            const router = stackRouter(routes);
            leaveScreen(router, 'treasury-manage', { steps: stepsPastGoneEnterprise(routes, routes.length - 1, KEY) });
            expect(router.stack[router.stack.length - 1]).toEqual(lands);
            expect(router.replaced, 'never leaves the app or replaces a screen with one under it').toBeNull();
        });
    }

    it('opened first (a notice on a cold start): to Home, never nowhere', () => {
        const routes = [manage(KEY)];
        const router = stackRouter(routes);
        leaveScreen(router, 'treasury-manage', { steps: stepsPastGoneEnterprise(routes, 0, KEY) });
        expect(router.replaced).toBe('/(tabs)');
    });

    it("the console leaves through this rule, not a fixed number of steps", () => {
        const src = fs.readFileSync(path.resolve(__dirname, '../../app/treasury-manage.tsx'), 'utf8');
        expect(src).toMatch(/stepsPastGoneEnterprise\(/);
        expect(src).not.toMatch(/steps:\s*2\b/);
    });
});

import { describe, expect, it } from 'vitest';
import { MAIN_TABS, MAIN_TAB_ROUTES, mainTabsFor } from '../main-tabs.js';

describe('the one list of main tabs, for both apps', () => {
    it('is the phone\'s six, in its order; People is no tab', () => {
        expect(MAIN_TABS).toEqual(['home', 'market', 'map', 'chat', 'commons', 'ledger']);
        expect(MAIN_TABS.map((id) => MAIN_TAB_ROUTES[id].phone)).toEqual(['index', 'market', 'map', 'chats', 'projects', 'ledger']);
        expect(MAIN_TABS.map((id) => MAIN_TAB_ROUTES[id].web)).toEqual(['home', 'marketplace', 'map', 'messages', 'projects', 'ledger']);
    });

    // [features, shown]
    const cases: ReadonlyArray<[Parameters<typeof mainTabsFor>[0], readonly string[]]> = [
        [undefined, MAIN_TABS],
        [null, MAIN_TABS],
        [{}, MAIN_TABS],
        [{ beans: true, decisions: false }, MAIN_TABS],
        [{ beans: false }, ['home', 'market', 'map', 'chat', 'commons']],
        [{ beans: false, decisions: true }, ['home', 'market', 'map', 'chat', 'commons']],
        [{ beans: false, decisions: false }, ['home', 'market', 'map', 'chat']],
        [{ beans: false, decisions: false, showcase: true }, MAIN_TABS],
    ];
    it.each(cases)('%o shows %o', (features, shown) => {
        expect(mainTabsFor(features)).toEqual(shown);
    });
});

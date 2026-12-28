import { readRootStackFrom } from '../root-stack';

/**
 * The root Stack with these screens open, the lowest first, for a test whose expo-router is a stand-in: a press that opens a
 * main tab then asks for what it asks for on the phone (utils/open-tab.ts), `dismissTo` with the tabs under the screen and
 * `replace` with none. Returns the way to stop. What each call does is measured in tabs-over-a-sheet.test.ts.
 */
export function openInTheRootStack(...screens: string[]): () => void {
    return readRootStackFrom({
        isReady: () => true,
        getRootState: () => ({ index: screens.length - 1, routeNames: ['(tabs)', ...screens], routes: screens.map((name) => ({ name })) }),
    });
}

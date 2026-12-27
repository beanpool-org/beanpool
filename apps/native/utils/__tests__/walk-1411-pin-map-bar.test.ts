// @vitest-environment jsdom
/**
 * Drop a pin from the new-listing screen, light look: the phone's clock and icons were white on the pale map (walk of
 * 1.4.11, Android 8). The screen is see-through, so the tabs' light bar stayed; utils/use-map-status-bar.ts pushes the
 * map's own on top while it shows.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const bars = vi.hoisted(() => ({ stack: [{ barStyle: 'light-content' }] as Array<{ barStyle: string }> }));
vi.mock('react-native', () => ({
    StatusBar: {
        pushStackEntry(props: { barStyle: string }) { const entry = { barStyle: props.barStyle }; bars.stack.push(entry); return entry; },
        popStackEntry(entry: { barStyle: string }) { const at = bars.stack.indexOf(entry); if (at >= 0) bars.stack.splice(at, 1); },
    },
}));

import { useMapStatusBar } from '../use-map-status-bar';

let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); root = null; });
const top = () => bars.stack.at(-1)!.barStyle;
function Probe({ showing, dark }: { showing: boolean; dark: boolean }) { useMapStatusBar(showing, dark); return null; }

describe('the icons over the pin map follow the map', () => {
    it.each([[false, 'dark-content'], [true, 'light-content']] as const)('dark map %s: %s while it shows, the tabs\' own after', (dark, want) => {
        const host = document.createElement('div');
        root = createRoot(host);
        const draw = (showing: boolean) => act(() => root!.render(createElement(Probe, { showing, dark }) as any));
        draw(false);
        expect(top()).toBe('light-content');
        draw(true);
        expect(top()).toBe(want);
        draw(false);
        expect(bars.stack).toHaveLength(1);
    });

    it('the new-listing screen shows it for its pin drop', () => {
        const src = fs.readFileSync(path.resolve(__dirname, '../../app/new-listing.tsx'), 'utf8');
        expect(src).toContain("useMapStatusBar(pinDropMode && showNewPost, theme === 'dark');");
    });
});

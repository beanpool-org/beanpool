// @vitest-environment jsdom
/**
 * The profile editor's Contact details placeholder fits its one line (walk of 26 Dec 2026, "Also seen" 4: at 320 dp and
 * 1.3× text it read "Phone, email, or WhatsA"; Android cuts a one-line placeholder, never wraps it). components/ContactDetailsInput.tsx
 * picks the words by the box's measured width (utils/words-that-fit.ts, the pattern Chats, People and New message use).
 * The editor's box: the screen less Settings' 20 dp each side (styles.content).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const screen = vi.hoisted(() => ({ width: 320, fontScale: 1.3 }));
vi.mock('react-native', () => ({
    useWindowDimensions: () => ({ width: screen.width, height: 640, scale: 2, fontScale: screen.fontScale }),
    // The box as a plain input: it reports the width it is laid out at, as React Native's onLayout does.
    TextInput: (props: { placeholder?: string; onLayout?: (e: unknown) => void; accessibilityLabel?: string }) => {
        useEffect(() => { props.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: screen.width - 40, height: 48 } } }); }, []);
        return createElement('input', { placeholder: props.placeholder, 'aria-label': props.accessibilityLabel });
    },
}));

import { ContactDetailsInput, contactPlaceholder } from '../../components/ContactDetailsInput';
import { textWidthDp } from '../words-that-fit';

const LONG = 'Phone, email, or WhatsApp';
const SHORT = 'Phone or email';

describe('the Contact details placeholder, by screen and text size', () => {
    // [screen width dp, font scale] → the words drawn. The box is the screen less 40 dp; its text is 16 sp, inside 30 dp of chrome.
    const ROWS: Array<[number, number, string]> = [
        [320, 1.3, SHORT], // the walk's old phone
        [320, 1.0, LONG],
        [360, 1.3, SHORT],
        [411, 1.0, LONG],
        [411, 1.3, LONG],
        [0, 1.0, SHORT], // before the box is laid out
    ];
    it.each(ROWS)('%i dp at %f×: "%s"', (width, scale, words) => {
        const box = Math.max(0, width - 40);
        expect(contactPlaceholder(box, scale)).toBe(words);
        // Whatever is drawn fits the box's line, or is the shortest there is.
        if (words === LONG) expect(textWidthDp(LONG, 16, scale)).toBeLessThanOrEqual(box - 30);
        else expect(textWidthDp(SHORT, 16, scale)).toBeLessThanOrEqual(Math.max(box - 30, textWidthDp(SHORT, 16, scale)));
    });
});

describe('the box itself, laid out', () => {
    let host: HTMLDivElement;
    let root: Root;
    beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
    afterEach(() => { act(() => root.unmount()); host.remove(); });

    it.each([[320, 1.3, SHORT], [411, 1.0, LONG]] as Array<[number, number, string]>)('%i dp at %f×: the placeholder reads "%s"', async (width, scale, words) => {
        screen.width = width;
        screen.fontScale = scale;
        await act(async () => { root.render(createElement(ContactDetailsInput, { accessibilityLabel: 'Contact details' }) as any); });
        await act(async () => { await Promise.resolve(); });
        expect(host.querySelector('input')?.getAttribute('placeholder')).toBe(words);
    });

    it('the profile editor draws this box for Contact details, never the long words on their own', () => {
        const src = fs.readFileSync(path.resolve(__dirname, '../../app/(tabs)/settings.tsx'), 'utf8');
        expect(src).toContain('<ContactDetailsInput');
        expect(src).not.toContain('placeholder={t("Phone, email, or WhatsApp")}');
    });
});

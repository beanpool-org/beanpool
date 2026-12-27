/**
 * `text-rainbow` is the banner's words: oat white with a dark glow, readable on the leafy header and the dark bottom bar and
 * nowhere else. On a pale pill (the People page's selected tab, owed web walk 27 Dec 2026) it read by its shadow alone. A new
 * use goes here only with the dark surface it sits on.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = __dirname;
const DARK_SURFACES = [
    'App.tsx', // the side menu (brand-on-page takes the page's ink in Light) and the bottom bar
    'components/AppHeader.tsx',
    'components/HeaderControls.tsx',
    'components/LobbyHeader.tsx',
    'pages/GuestLobby.tsx', // as App.tsx
];

function sources(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return sources(path);
        return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
    });
}

describe('text-rainbow', () => {
    it('is used only on the banner and the bottom bar', () => {
        const users = sources(SRC)
            .filter((path) => /className[^\n]*\btext-rainbow\b/.test(readFileSync(path, 'utf8')))
            .map((path) => relative(SRC, path))
            .sort();
        expect(users).toEqual(DARK_SURFACES);
    });
});

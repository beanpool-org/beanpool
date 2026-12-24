/**
 * A member's name has one length rule, read from core (name-box.ts MEMBER_NAME_MAX, JOIN_NAME_MAX), and no name box, door
 * or route writes a number of its own (sweep B20, P28: the web's profile boxes said 20 where the node kept 32, and 24 places
 * across the node and both apps each wrote 20 or 32 for a member's name). This walks every source file of the node and
 * both apps for the forms those copies took: a name cut at 20 or 32, a name constant set to a number, a knock's name limit
 * as a number, a name length compared with 20 or 32, a suggestion's default length, and a name box with maxLength 20 or 32.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const DIRS = ['apps/server/src', 'apps/pwa/src', 'apps/native/app', 'apps/native/utils', 'apps/native/components'];
const NOT_SOURCE = /(__tests__|\.test\.|\/test-|node_modules)/;

/** A number of its own for a member's name, on one line. */
const LINE_FORMS: RegExp[] = [
    /(callsign|name)[^\n]*\.slice\(0, ?(20|32)\)/i,
    /\b(MAX_JOIN_CALLSIGN|MAX_JOIN_NAME|KNOCK_CALLSIGN_CHARS)\s*=\s*\d/,
    /\bcallsignChars:\s*\d/,
    /\bcallsign[^\n]*\.length\s*[<>]=?\s*(20|32)\b/i,
    /\b(suggestionFor|nameSuggestionFor|suggestCallsigns)\b[^\n]*maxLength\s*=\s*\d/,
    /^\s*maxLength\s*=\s*\d+,\s*$/,
];

/**
 * Not a member's name. Each with its reason; a new entry needs one too.
 *   - the node's own name (Settings → the node's name, place and contact): a community's name, not a member's.
 */
const NOT_A_MEMBER_NAME = new Set([
    "apps/server/src/routes/community.ts: if (callsign !== undefined) updates.callsign = (callsign || '').slice(0, 20);",
]);

function sourceFiles(): string[] {
    const files: string[] = [];
    const walk = (dir: string) => {
        for (const e of readdirSync(dir, { withFileTypes: true })) {
            const p = join(dir, e.name);
            if (NOT_SOURCE.test(`${p}/`)) continue;
            if (e.isDirectory()) walk(p);
            else if (/\.(ts|tsx)$/.test(e.name)) files.push(p);
        }
    };
    for (const d of DIRS) walk(resolve(ROOT, d));
    return files;
}

function ownNumbers(): string[] {
    const found: string[] = [];
    for (const file of sourceFiles()) {
        const at = relative(ROOT, file);
        const lines = readFileSync(file, 'utf8').split('\n');
        lines.forEach((line, i) => {
            const said = `${at}: ${line.trim()}`;
            if (NOT_A_MEMBER_NAME.has(said)) return;
            if (LINE_FORMS.some((form) => form.test(line))) found.push(`${at}:${i + 1}: ${line.trim()}`);
            // A text box held to 20 or 32 characters with a name beside it.
            const box = /maxLength=\{(20|32)\}/.exec(line);
            if (box && /callsign|name\b/i.test(lines.slice(Math.max(0, i - 6), i + 4).join('\n'))) found.push(`${at}:${i + 1}: ${line.trim()}`);
        });
    }
    return found;
}

describe('one length rule for a member\'s name, read from core', () => {
    it('the walk reads the node and both apps (a moved folder would make it pass by reading nothing)', () => {
        const files = sourceFiles().map((f) => relative(ROOT, f));
        for (const f of ['apps/server/src/engine/members.ts', 'apps/pwa/src/pages/ProfilePage.tsx', 'apps/pwa/src/components/ProfileSetup.tsx', 'apps/native/app/(tabs)/settings.tsx', 'apps/native/app/profile-setup.tsx']) {
            expect(files).toContain(f);
        }
    });

    it('no name box, door or route in the node or either app writes a length of its own', () => {
        expect(ownNumbers()).toEqual([]);
    });
});

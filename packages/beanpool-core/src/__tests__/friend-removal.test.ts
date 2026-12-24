/**
 * A friend's removal sticks and is asked first, on both apps (bug + UX sweep 23 Dec, bundle B6: S8, P26).
 *
 * The invariant: the community removes first and the app's list follows; a removal that didn't go through is said and
 * they stay listed; every place that removes asks first; and the phone's sync never sends back, as an add, a friend the
 * community's list lacks (apps/native/utils/friends-mirror.ts). This file holds the shared reading of the community's
 * answer, and enumerates every removal on both apps FROM THE CODE, so a new one that skips the ask or the community
 * fails here. apps/native/utils/__tests__/friend-removal-sticks.test.ts walks each answer and the sync on the phone's
 * real schema; apps/pwa/src/pages/PeoplePage.removeFriend.test.tsx walks the web's.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FRIEND_NOT_THERE, friendRemovalNoneThere } from '../friend-removal.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');

/** Every source file (no tests) under `dirs`, repo-relative. */
function sources(dirs: string[]): string[] {
    const out: string[] = [];
    const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name === '__tests__' || name === 'dist') continue;
            const p = join(dir, name);
            if (statSync(p).isDirectory()) walk(p);
            else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(relative(ROOT, p));
        }
    };
    for (const d of dirs) walk(resolve(ROOT, d));
    return out.sort();
}
/** The text of the function a call at `at` sits in: from the nearest function start before it. */
function enclosing(src: string, at: number): string {
    const before = src.slice(0, at);
    const starts = [...before.matchAll(/(?:^|\n)\s*(?:export\s+)?(?:(?:async\s+)?function\s+\w+|const\s+\w+\s*=\s*async\s*\()/g)];
    const from = starts.length ? starts[starts.length - 1].index! : 0;
    return src.slice(from, at);
}

describe("the community's answer to a removal", () => {
    it.each([
        ['Failed to remove friend — friend relationship not found', true],
        ['failed to remove friend — FRIEND RELATIONSHIP NOT FOUND', true],
        ['The community is busy. Try again soon.', false],
        ['relationship not found', false],
        ['', false],
        [undefined, false],
        [null, false],
        [404, false],
    ] as const)('%j: no such friend there = %s', (message, noneThere) => {
        expect(friendRemovalNoneThere(message)).toBe(noneThere);
    });

    it("matches the sentence the node's route sends for a pair it holds no friendship for", () => {
        const route = read('apps/server/src/routes/community.ts');
        const remove = route.slice(route.indexOf("router.post('/api/friends/remove'"));
        const sentence = /error: '([^']*relationship not found[^']*)'/.exec(remove.slice(0, remove.indexOf('});')))?.[1];
        expect(sentence, 'the remove route names a missing friendship').toBeTruthy();
        expect(FRIEND_NOT_THERE.test(sentence!)).toBe(true);
    });
});

describe('every friend removal on both apps, read from the code', () => {
    const PHONE = sources(['apps/native/app', 'apps/native/components', 'apps/native/utils', 'apps/native/services']);
    const WEB = sources(['apps/pwa/src']);
    const DB = 'apps/native/utils/db.ts';

    it('the phone: the remove route is sent only by removeFriendOnNode, and no other removal exists', () => {
        const db = read(DB);
        const sends = [...db.matchAll(/_syncFriendToServer\('remove'/g)].map(m => /function (\w+)/.exec(enclosing(db, m.index!))?.[1]);
        expect(sends).toEqual(['removeFriendOnNode']);
        expect(db.match(/'\/api\/friends\/remove'/g)?.length).toBe(1);
        expect(PHONE.filter(f => /\bremoveFriendLocal\b/.test(read(f)))).toEqual([]);
    });

    it("the phone: a friends row leaves this phone only after the community took the removal, or by the community's own list", () => {
        const db = read(DB);
        const deletes = [...db.matchAll(/DELETE FROM friends\b(?!_)/g)].map(m => /function (\w+)/.exec(enclosing(db, m.index!))?.[1]);
        expect(deletes.length).toBeGreaterThan(0);
        expect([...new Set(deletes)].sort()).toEqual(['applyDelta', 'removeFriendOnNode']);
        // The sync's old heal: every friend the community's list lacked was sent back to it as an add.
        const applyDelta = db.slice(db.indexOf('export async function applyDelta('));
        expect(applyDelta.slice(0, applyDelta.indexOf('\nexport ')).includes("_syncFriendToServer('add'")).toBe(false);
    });

    it('the phone: every place that removes asks first, in one way', () => {
        const callers = PHONE.filter(f => f !== DB && /\bremoveFriendOnNode\(/.test(read(f)));
        expect(callers).toEqual(['apps/native/components/BlockedFriendRemove.tsx', 'apps/native/components/friend-remove-ask.ts']);
        for (const f of callers) {
            const src = read(f);
            const at = src.indexOf('removeFriendOnNode(myKey');
            expect(at, f).toBeGreaterThan(0);
            // Called from the ask's Remove button, never straight from a tap: either inside the ask itself, or in a
            // function that only an ask's button runs.
            const fn = enclosing(src, at);
            if (fn.includes('Alert.alert(')) continue;
            const name = /const\s+(\w+)\s*=\s*async\s*\(/.exec(fn)?.[1];
            expect(name, `${f}: the function that removes`).toBeTruthy();
            const runs = [...src.matchAll(new RegExp(`\\b${name}\\(\\)`, 'g'))];
            expect(runs.length, `${f}: ${name}() is run`).toBeGreaterThan(0);
            for (const r of runs) expect(src.slice(Math.max(0, r.index! - 400), r.index!).includes('Alert.alert('), `${f}: ${name}() runs from an ask`).toBe(true);
        }
        const askers = PHONE.filter(f => /\baskRemoveFriend\(/.test(read(f)) && !f.endsWith('friend-remove-ask.ts'));
        expect(askers).toEqual(['apps/native/app/(tabs)/people.tsx', 'apps/native/app/public-profile.tsx']);
        expect(read('apps/native/app/(tabs)/people.tsx').match(/\baskRemoveFriend\(/g)?.length).toBe(2);
    });

    it('the web: every removal asks first, and only a removal the community took or had nothing for takes them off', () => {
        const callers = WEB.filter(f => f !== 'apps/pwa/src/lib/api.ts' && /\bremoveFriendApi\(/.test(read(f)));
        expect(callers).toEqual(['apps/pwa/src/pages/PeoplePage.tsx', 'apps/pwa/src/pages/SettingsPage.tsx']);
        for (const f of callers) {
            const src = read(f);
            const calls = [...src.matchAll(/\bremoveFriendApi\(identity/g)];
            expect(calls.length, f).toBeGreaterThan(0);
            for (const m of calls) {
                const fn = enclosing(src, m.index!);
                expect(fn.includes('window.confirm('), `${f}: asked first`).toBe(true);
                const after = src.slice(m.index!, m.index! + 900);
                expect(after.includes('friendRemovalNoneThere('), `${f}: reads the answer with the shared rule`).toBe(true);
            }
        }
    });

    it('both apps ask the same question on People and a profile', () => {
        const ask = "t('Remove {name} from your friends?'";
        expect(read('apps/native/components/friend-remove-ask.ts').includes(ask)).toBe(true);
        expect(read('apps/pwa/src/pages/PeoplePage.tsx').includes(ask)).toBe(true);
    });
});

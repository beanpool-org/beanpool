/**
 * A friend's removal sticks and is asked first, on both apps (bug + UX sweep 23 Dec, bundle B6: S8, P26).
 *
 * The invariant: the community removes first and the app's list follows; a removal that didn't go through is said and
 * they stay listed; every place that removes asks first; and the phone's sync never sends back, as an add, a friend the
 * community's list lacks (apps/native/utils/friends-mirror.ts); an add the phone made off-grid leaves its list only when the
 * community refuses it for good, in its own answer (utils/db.ts settleRefusedFriendAdd). This file holds the shared reading of the community's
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

    it("the phone: a friends row leaves this phone only after the community took the removal, or by the community's own list, or on its final refusal of an off-grid add", () => {
        const db = read(DB);
        const deletes = [...db.matchAll(/DELETE FROM friends\b(?!_)/g)].map(m => /function (\w+)/.exec(enclosing(db, m.index!))?.[1]);
        expect(deletes.length).toBeGreaterThan(0);
        expect([...new Set(deletes)].sort()).toEqual(['applyDelta', 'removeFriendOnNode', 'settleRefusedFriendAdd']);
        // The sync's old heal: every friend the community's list lacked was sent back to it as an add.
        const applyDelta = db.slice(db.indexOf('export async function applyDelta('));
        expect(applyDelta.slice(0, applyDelta.indexOf('\nexport ')).includes("_syncFriendToServer('add'")).toBe(false);
    });

    it("the phone: an off-grid add leaves this phone's list only on the community's own final refusal of it", () => {
        // settleRefusedFriendAdd (the third removal above) drops a friends row with no removal asked for, so each link of
        // the chain that keeps it to the community's own final answer is read here, and breaking any one fails.
        const db = read(DB);
        /** A top-level function of db.ts, from its start to its closing brace. */
        const body = (name: string) => {
            const at = db.indexOf(`async function ${name}(`);
            expect(at, name).toBeGreaterThan(0);
            const rest = db.slice(at);
            return rest.slice(0, rest.indexOf('\n}\n') + 2);
        };
        // Nothing but db.ts can run it.
        expect(/export\s+(?:async\s+)?function\s+settleRefusedFriendAdd\b/.test(db)).toBe(false);
        expect(PHONE.filter(f => f !== DB && /\bsettleRefusedFriendAdd\b/.test(read(f)))).toEqual([]);
        // Run only where an add this phone sent was answered: in that add's own catch, once the community's final code
        // was read off the answer, after a missing code has returned (still unsent, sent again), and with that code.
        const calls = [...db.matchAll(/\bsettleRefusedFriendAdd\(/g)].filter(m => !/function\s+$/.test(db.slice(m.index! - 20, m.index!)));
        expect(calls.length).toBeGreaterThan(0);
        for (const m of calls) {
            const fn = enclosing(db, m.index!);
            expect(/function (\w+)/.exec(fn)?.[1]).toBe('resendUnsentFriendAdds');
            const sent = fn.indexOf("await _syncFriendToServer('add'");
            const caught = fn.slice(sent).search(/\} catch \(e\b/) + sent;
            const final = fn.indexOf('const code = friendAddRefusedFor(e);', caught);
            const none = fn.indexOf('if (!code) {', final);
            expect(sent, 'the add is sent').toBeGreaterThan(0);
            expect(caught, "in the add's own catch").toBeGreaterThan(sent);
            expect(final, 'the final code read off its answer').toBeGreaterThan(caught);
            expect(none, 'a missing code is looked for').toBeGreaterThan(final);
            expect(/^if \(!code\) \{[^}]*\breturn;\s*\}/.test(fn.slice(none)), 'a missing code returns before any settle').toBe(true);
            expect(db.slice(m.index!).startsWith('settleRefusedFriendAdd(ownerPubkey, friendPubkey, code)'), 'settled with that code').toBe(true);
        }
        // Only an add this copy still holds as unsent: never a friend the community took, nor one added on the web.
        const settle = body('settleRefusedFriendAdd');
        const held = settle.indexOf('SELECT 1 FROM friend_adds_unsent WHERE owner_pubkey = ? AND friend_pubkey = ?');
        const gate = settle.indexOf('if (!held) return false;');
        const drop = settle.search(/DELETE FROM friends\b(?!_)/);
        expect(held, 'looks for the unsent add').toBeGreaterThan(0);
        expect(gate, 'none held, nothing dropped').toBeGreaterThan(held);
        expect(drop, 'the row goes after both').toBeGreaterThan(gate);
        // The final code is the community's own: read only off an answer in its own words (`nodeAnswered`), and only the
        // two codes POST /api/friends/add itself refuses with.
        const mirror = read('apps/native/utils/friends-mirror.ts');
        expect(/e\.nodeAnswered !== true[^\n]*return null/.test(mirror)).toBe(true);
        expect(/FRIEND_ADD_FINAL_CODES = \[([^\]]*)\]/.exec(mirror)?.[1]).toBe("'blocked', 'not_member'");
        const route = read('apps/server/src/routes/community.ts');
        const add = route.slice(route.indexOf("router.post('/api/friends/add'"));
        const addRoute = add.slice(0, add.indexOf('\n});'));
        for (const code of ['blocked', 'not_member']) expect(addRoute.includes(`code: '${code}'`), code).toBe(true);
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

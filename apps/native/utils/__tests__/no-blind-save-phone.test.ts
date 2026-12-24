/**
 * A value the app did not read is never saved back, on the phone (bug + UX sweep B1, 23 Dec 2026: S3, and the phone side of
 * S1 and S2; core no-blind-save.ts, whose table test walks the rule itself: packages/beanpool-core/src/__tests__/no-blind-save.test.ts).
 *
 * - Every notification switch, the reminder ticks and the two privacy switches save through core's settingSaver: their own
 *   key alone, put back to what the community holds with "Not saved" when the save fails (S3: they stayed flipped with only
 *   a console.warn; review of #3448: two taps whose saves both failed were put back to the first tap's unsaved value).
 * - The switches and ticks are drawn only from a read the community answered; a read that failed says so with Try again.
 * - Edit profile's Save sends the bio and the contact only when the member touched them (the row they start from may be
 *   missing or older than the community's, and the node reads '' or null as "clear it").
 *
 * These pin the wiring in the source; the behaviour is walked on the drawn screen in settings-words-render.test.ts
 * ("A value the phone did not read is never saved back": a failed read, a failed switch and tick save, a name-only Save).
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

/** Code only: what a comment says is not what the screen does. */
const code = (s: string) => s.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const settings = () => code(fs.readFileSync(path.resolve(__dirname, '../../app/(tabs)/settings.tsx'), 'utf-8'));
/** From `start` to the first `end` after it. */
function slice(s: string, start: string, end: string): string {
    const from = s.indexOf(start);
    expect(from, `missing: ${start}`).toBeGreaterThan(-1);
    const to = s.indexOf(end, from + start.length);
    expect(to, `missing after ${start}: ${end}`).toBeGreaterThan(from);
    return s.slice(from, to);
}

const SWITCHES: Array<[key: string, state: string, setter: string]> = [
    ['notify_chat', 'notifChat', 'setNotifChat'],
    ['notify_forum', 'notifForum', 'setNotifForum'],
    ['notify_marketplace', 'notifMarketplace', 'setNotifMarketplace'],
    ['notify_asked', 'notifAsked', 'setNotifAsked'],
    ['notify_new_events', 'notifNewEvents', 'setNotifNewEvents'],
    ['notify_escrow', 'notifEscrow', 'setNotifEscrow'],
    ['notify_knocks', 'notifKnocks', 'setNotifKnocks'],
    // Legal & Privacy: the same members' preferences, the same saver (review of #3448, the class closed).
    ['show_as_connection_in_common', 'showAsConnection', 'setShowAsConnection'],
];

describe('the phone never saves back what it did not read', () => {
    describe('notification switches: each its own key, put back with "Not saved" when the save fails (S3)', () => {
        for (const [key, state, setter] of SWITCHES) {
            it(`${key}: through the one saver, its own key and the value shown`, () => {
                expect(settings()).toContain(`onPress={() => { void saveNotifSetting('${key}', ${state}, !${state}, ${setter}); }}`);
            });
        }

        it('"Show who invited me" too, by its own key on its own route', () => {
            expect(settings()).toContain("onPress={() => { void saveOnTheSpot('inviterShown', inviterShown, !inviterShown, setInviterShown, (one) => signedRequestWithMethod('PUT', '/api/profile/privacy', one)); }}");
        });

        it('no switch saves on its own any more, puts itself back to its own tap\'s value, or only logs a failure', () => {
            const s = settings();
            expect(s).not.toMatch(/preferences: \{ notify_[a-z_]+: next \}/);
            expect(s).not.toContain("console.warn('[Prefs]', e)");
            expect(s).not.toMatch(/set(ShowAsConnection|InviterShown)\(!next\)/);
            expect(s).not.toContain('show_as_connection_in_common: next');
        });

        it('the saver is core\'s, sends the one key, and says "Not saved" in the community\'s words or ours', () => {
            const notif = slice(settings(), 'const saveNotifSetting = async', '\n    };\n');
            const onTheSpot = slice(settings(), 'const saveOnTheSpot = async', '\n    };\n');
            expect(settings()).toContain('const saveSetting = React.useRef(settingSaver()).current;');
            expect(notif).toContain("signedRequest('/api/members/preferences', { publicKey, preferences: one })");
            expect(notif).toContain('await saveOnTheSpot(key, before, next, show, ');
            expect(onTheSpot).toContain('await saveSetting({ key, before, next, show, send });');
            expect(onTheSpot).toMatch(/Alert\.alert\(t\('Not saved'\), [^\n]*signedRequestWords\(said\) : t\('Your community could not save that\.'\)\)/);
        });

        it('the reminder ticks go the same way, by their one key', () => {
            expect(settings()).toContain('const saveEventReminders = (next: number[]) => { void saveNotifSetting(REMINDER_PREF_KEY, eventReminders, next, setEventReminders); };');
        });
    });

    describe('notification settings: drawn only from a read the community answered (S2 on the phone)', () => {
        it('the read is "read" only when the community answered with an object', () => {
            const body = slice(settings(), 'const loadNotifPrefs = async () => {', '\n    };\n');
            expect(body).toContain("setNotifRead('loading');");
            expect(body).toContain("let read: ReadState = 'failed';");
            expect(body).toMatch(/if \(prefs && typeof prefs === 'object'\) \{[\s\S]*read = 'read';\s*\}/);
            expect(body).toContain('setNotifRead(read);');
        });

        it('a failed read draws "Couldn\'t load" with Try again, never the switches', () => {
            const s = settings();
            expect(s).toMatch(/notifRead === 'loading' \? \([\s\S]*?\) : notifRead === 'failed' \? \(\s*<View testID="settings-notif-read-failed">/);
            const failed = slice(s, '<View testID="settings-notif-read-failed">', '</View>');
            expect(failed).toContain(`t("Couldn't load your notification settings. Check your connection and try again.")`);
            expect(failed).toContain('onPress={() => { void loadNotifPrefs(); }}');
            expect(failed).toContain("t('Try again')");
        });

        it('the reminder ticks are drawn only once read', () => {
            expect(settings()).toContain("{notifRead === 'read' && (");
            expect(settings()).not.toContain('notifLoading');
        });
    });

    describe('Edit profile: the bio and the contact go only when the member touched them (S1 on the phone)', () => {
        it('the Save takes what was touched before anything is awaited', () => {
            expect(settings()).toMatch(/profileLoadSeqRef\.current\+\+;\s*const touched = \{ \.\.\.editedRef\.current \};/);
        });

        it('the node is sent only the touched ones', () => {
            const s = settings();
            expect(s).toContain('const payloadObj: any = { publicKey: identity.publicKey };');
            expect(s).toContain('if (touched.bio) payloadObj.bio = bio.trim();');
            expect(s).toContain('if (touched.contact) payloadObj.contact = contact.trim() ? { value: contact.trim(), visibility: contactVisibility } : null;');
            expect(s).not.toMatch(/payloadObj[^\n]*=\s*\{[^}]*\bbio: bio\.trim\(\)/);
        });

        it('and the row on the phone the same', () => {
            const s = settings();
            expect(s).toContain('const localUpdate: any = { callsign: savedCallsign };');
            expect(s).toContain('if (touched.bio) localUpdate.bio = bio.trim();');
            expect(s).toMatch(/if \(touched\.contact\) \{\s*localUpdate\.contact_value = contact\.trim\(\);/);
        });
    });
});

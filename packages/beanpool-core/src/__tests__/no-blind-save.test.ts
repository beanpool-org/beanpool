/**
 * A value the app did not read is never saved back (bug + UX sweep B1, 23 Dec 2026; core no-blind-save.ts).
 *
 * One table walks every way a profile Save can stand against what the form read: a read that failed, nothing changed,
 * each field changed alone, a field emptied, and the photo removed or picked. A second walks a switch's save: taken,
 * refused by an error, refused in the body, and overtaken by a newer tap. Each row names what the node is sent, and
 * nothing else may be in it.
 */
import { describe, expect, it } from 'vitest';
import { profileChangesToSend, settingSaver, type ContactShare, type ProfileFields } from '../no-blind-save.js';

const PHOTO = 'data:image/jpeg;base64,/9j/held';
const NEW_PHOTO = 'data:image/jpeg;base64,/9j/new';
const PHONE: ContactShare = { value: '0400 000 000', visibility: 'friends' };
const READ: ProfileFields = { avatar: PHOTO, bio: 'Bakes on Fridays', contact: PHONE };
const AS_READ: ProfileFields = { ...READ };

interface ProfileRow { name: string; shown: ProfileFields | null; now: ProfileFields; send: ProfileFields | null }

const PROFILE_ROWS: ProfileRow[] = [
    // S1: the read failed, the form is empty. Nothing may be sent, so the photo, bio and contact stay on the node.
    { name: 'the read failed: nothing is sent, whatever the form holds', shown: null, now: { avatar: null, bio: '', contact: null }, send: null },
    { name: 'the read failed and the member typed a bio: still nothing', shown: null, now: { avatar: null, bio: 'Hello', contact: null }, send: null },
    // Read, and the member changed only their name (the name is not one of these fields): none of them goes.
    { name: 'nothing changed: an empty send (the node keeps all three)', shown: READ, now: AS_READ, send: {} },
    { name: 'a new photo picked: the photo alone', shown: READ, now: { ...AS_READ, avatar: NEW_PHOTO }, send: { avatar: NEW_PHOTO } },
    { name: 'Remove photo: the photo alone, as null (clear it)', shown: READ, now: { ...AS_READ, avatar: null }, send: { avatar: null } },
    { name: 'the bio edited: the bio alone', shown: READ, now: { ...AS_READ, bio: 'Bakes on Saturdays' }, send: { bio: 'Bakes on Saturdays' } },
    { name: 'the bio emptied: the bio alone, as empty (clear it)', shown: READ, now: { ...AS_READ, bio: '' }, send: { bio: '' } },
    { name: 'the contact edited: the contact alone', shown: READ, now: { ...AS_READ, contact: { ...PHONE, value: '0400 111 111' } }, send: { contact: { ...PHONE, value: '0400 111 111' } } },
    { name: 'only who sees the contact changed: the contact alone', shown: READ, now: { ...AS_READ, contact: { ...PHONE, visibility: 'community' } }, send: { contact: { ...PHONE, visibility: 'community' } } },
    { name: 'the contact emptied: the contact alone, as null (clear it)', shown: READ, now: { ...AS_READ, contact: null }, send: { contact: null } },
    // A member with nothing yet: a first photo or bio goes, the rest stays out.
    { name: 'nothing held, a first photo picked: the photo alone', shown: { avatar: null, bio: '', contact: null }, now: { avatar: NEW_PHOTO, bio: '', contact: null }, send: { avatar: NEW_PHOTO } },
    { name: 'nothing held, nothing chosen: an empty send', shown: { avatar: null, bio: '', contact: null }, now: { avatar: null, bio: '', contact: null }, send: {} },
    // A form that holds only some fields (the wizard holds the photo alone): the others are never sent.
    { name: 'the wizard: the photo unchanged, no bio or contact in it: an empty send', shown: { avatar: PHOTO }, now: { avatar: PHOTO }, send: {} },
    { name: 'the wizard: another photo: the photo alone', shown: { avatar: PHOTO }, now: { avatar: NEW_PHOTO }, send: { avatar: NEW_PHOTO } },
    { name: 'the wizard: the read failed: nothing', shown: null, now: { avatar: NEW_PHOTO }, send: null },
];

describe('profileChangesToSend: a Save sends only what the member changed from what was read', () => {
    for (const row of PROFILE_ROWS) {
        it(row.name, () => {
            expect(profileChangesToSend(row.shown, row.now)).toEqual(row.send);
        });
    }

    it('never names a field the member left as read (every field, every row)', () => {
        for (const row of PROFILE_ROWS) {
            const send = profileChangesToSend(row.shown, row.now);
            if (!send || !row.shown) continue;
            for (const key of Object.keys(send) as (keyof ProfileFields)[]) {
                expect(JSON.stringify(row.now[key] ?? null), `${row.name}: ${key}`).not.toBe(JSON.stringify(row.shown[key] ?? null));
            }
        }
    });
});

type Outcome = 'taken' | 'refused' | 'overtaken';
interface SwitchRow { name: string; answer: 'ok' | 'throws' | 'success-false'; newerTap: boolean; outcome: Outcome; shownAfter: boolean }

// The switch starts ON (as read) and the member turns it OFF.
const SWITCH_ROWS: SwitchRow[] = [
    { name: 'taken: stays off, one key sent', answer: 'ok', newerTap: false, outcome: 'taken', shownAfter: false },
    // S3: a failed save is put back, and the screen is told so it can say "Not saved".
    { name: 'the save throws (offline, a 5xx): back on, refused', answer: 'throws', newerTap: false, outcome: 'refused', shownAfter: true },
    { name: 'the node answers { success: false }: back on, refused', answer: 'success-false', newerTap: false, outcome: 'refused', shownAfter: true },
    // A second tap on the same switch while the first was out is the one that counts: the first's failure leaves it alone.
    { name: 'overtaken by a newer tap: the older failure leaves the switch as the newer tap set it', answer: 'throws', newerTap: true, outcome: 'overtaken', shownAfter: true },
];

describe('settingSaver: a switch saves its own key alone, and a save that fails puts it back', () => {
    for (const row of SWITCH_ROWS) {
        it(row.name, async () => {
            const saveSetting = settingSaver();
            let shown = true;
            const sent: Record<string, unknown>[] = [];
            let answerFirst!: () => void;
            const first = saveSetting({
                key: 'notify_chat', before: true, next: false, show: (v) => { shown = v; },
                send: (one) => {
                    sent.push(one);
                    return new Promise((resolve, reject) => {
                        answerFirst = () => row.answer === 'throws' ? reject(new Error('offline')) : resolve(row.answer === 'ok' ? { success: true } : { success: false });
                    });
                },
            });
            expect(shown).toBe(false);
            if (row.newerTap) {
                // The member taps it back on before the first answer comes: that save is taken.
                await saveSetting({ key: 'notify_chat', before: false, next: true, show: (v) => { shown = v; }, send: async (one) => { sent.push(one); return { success: true }; } });
            }
            answerFirst();
            const result = await first;
            expect(shown).toBe(row.shownAfter);
            const outcome: Outcome = result.saved ? 'taken' : 'overtaken' in result ? 'overtaken' : 'refused';
            expect(outcome).toBe(row.outcome);
            // Exactly one key in every save: never the other switches as this screen holds them.
            for (const one of sent) expect(Object.keys(one)).toEqual(['notify_chat']);
            expect(sent[0]).toEqual({ notify_chat: false });
        });
    }

    it('a list setting (the reminder ticks) goes back to the list it was', async () => {
        const saveSetting = settingSaver();
        let shown: number[] = [1440];
        const result = await saveSetting({ key: 'eventReminderOffsets', before: shown, next: [1440, 120], show: (v) => { shown = v; }, send: async () => { throw new Error('offline'); } });
        expect(result.saved).toBe(false);
        expect(shown).toEqual([1440]);
    });

    it('a failure on one key never puts back another key a newer tap changed', async () => {
        const saveSetting = settingSaver();
        const shown: Record<string, boolean> = { notify_chat: true, notify_escrow: true };
        let failChat!: () => void;
        const chat = saveSetting({ key: 'notify_chat', before: true, next: false, show: (v) => { shown.notify_chat = v; }, send: () => new Promise((_, reject) => { failChat = () => reject(new Error('offline')); }) });
        await saveSetting({ key: 'notify_escrow', before: true, next: false, show: (v) => { shown.notify_escrow = v; }, send: async () => ({ success: true }) });
        failChat();
        await chat;
        expect(shown).toEqual({ notify_chat: true, notify_escrow: false });
    });
});

/**
 * A value the app did not read is never saved back (bug + UX sweep B1, 23 Dec 2026; core no-blind-save.ts).
 *
 * One table walks every way a profile Save can stand against what the form read: a read that failed, nothing changed,
 * each field changed alone, a field emptied, and the photo removed or picked. A second walks a switch's save: taken,
 * refused by an error, refused in the body, and overtaken by a newer tap. Each row names what the node is sent, and
 * nothing else may be in it. A third walks two taps whose saves are both out, in each order of answers, and a last one
 * walks every order of up to three taps and their answers, each answer taken or refused either way: once a switch's
 * saves have all answered it shows what the node holds (review of #3448: two failed taps left the first tap's value).
 */
import { describe, expect, it } from 'vitest';
import { profileChangesToSend, settingSaver, type ContactShare, type ProfileFields, type SettingSaveResult } from '../no-blind-save.js';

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

    // Review of #3448: the switch is read ON, tap 1 turns it OFF and its answer is slow, tap 2 turns it back ON before
    // tap 1 answers. Whatever order the answers come in, the switch ends showing what the node holds: the newest tap the
    // node took (taps reach it in the order they were made), or ON as read when it took neither.
    const TWO_TAP_ROWS: { name: string; answers: [first: 1 | 2, firstOk: boolean, second: 1 | 2, secondOk: boolean]; shownAfter: boolean; tap1: Outcome; tap2: Outcome }[] = [
        { name: 'two taps, both fail, tap 1 answers first: the switch shows what the node holds (on)', answers: [1, false, 2, false], shownAfter: true, tap1: 'overtaken', tap2: 'refused' },
        { name: 'two taps, both fail, tap 2 answers first: the switch shows what the node holds (on)', answers: [2, false, 1, false], shownAfter: true, tap1: 'overtaken', tap2: 'refused' },
        { name: 'tap 2 fails first, then tap 1 is taken: the switch shows off, as the node holds', answers: [2, false, 1, true], shownAfter: false, tap1: 'taken', tap2: 'refused' },
        { name: 'tap 1 is taken, then tap 2 fails: the switch shows off, as the node holds', answers: [1, true, 2, false], shownAfter: false, tap1: 'taken', tap2: 'refused' },
        { name: 'tap 1 fails, then tap 2 is taken: on, as the node holds', answers: [1, false, 2, true], shownAfter: true, tap1: 'overtaken', tap2: 'taken' },
        { name: 'tap 2 is taken, then tap 1 is taken late: stays on (the node took tap 2 after tap 1)', answers: [2, true, 1, true], shownAfter: true, tap1: 'taken', tap2: 'taken' },
    ];
    for (const row of TWO_TAP_ROWS) {
        it(row.name, async () => {
            const saveSetting = settingSaver();
            let shown = true;
            const answer: Record<1 | 2, (ok: boolean) => void> = { 1: () => {}, 2: () => {} };
            const tap = (n: 1 | 2) => saveSetting({
                key: 'notify_chat', before: shown, next: !shown, show: (v) => { shown = v; },
                send: () => new Promise((resolve, reject) => { answer[n] = (ok) => ok ? resolve({ success: true }) : reject(new Error('timeout')); }),
            });
            const results = { 1: tap(1), 2: tap(2) };
            expect(shown).toBe(true);
            const [first, firstOk, second, secondOk] = row.answers;
            answer[first](firstOk);
            await results[first];
            answer[second](secondOk);
            await results[second];
            expect(shown).toBe(row.shownAfter);
            const outcome = (r: SettingSaveResult): Outcome => r.saved ? 'taken' : 'overtaken' in r ? 'overtaken' : 'refused';
            expect(outcome(await results[1])).toBe(row.tap1);
            expect(outcome(await results[2])).toBe(row.tap2);
        });
    }
});

/**
 * Every order of up to three taps on one switch and their answers (a tap answers only after it was made), each answer
 * taken, thrown or `{ success: false }`. The node takes the taps in the order they were made, so it holds the newest tap
 * it took, or the value as read when it took none. After every step:
 *  - while the newest tap is out, the switch shows that tap's value (no older answer moves it under the member's finger);
 *  - once the newest tap has answered, the switch shows what the node holds;
 *  - a taken save answers `saved`, a refused one `refused` ("Not saved") when no newer tap was made, else `overtaken`;
 *  - every save sends its own key alone, with that tap's value.
 */
describe('settingSaver: once every save has answered, the switch shows what the node holds (every order, up to three taps)', () => {
    type Answer = 'taken' | 'throws' | 'success-false';
    type Step = { tap: true } | { answer: number };
    const ANSWERS: Answer[] = ['taken', 'throws', 'success-false'];

    function orders(taps: number): Step[][] {
        const all: Step[][] = [];
        const walk = (made: number, waiting: number[], steps: Step[]) => {
            if (made === taps && waiting.length === 0) { all.push(steps); return; }
            if (made < taps) walk(made + 1, [...waiting, made], [...steps, { tap: true }]);
            for (const i of waiting) walk(made, waiting.filter((w) => w !== i), [...steps, { answer: i }]);
        };
        walk(0, [], []);
        return all;
    }
    function answerSets(taps: number): Answer[][] {
        if (taps === 0) return [[]];
        return answerSets(taps - 1).flatMap((rest) => ANSWERS.map((a) => [...rest, a]));
    }
    const label = (steps: Step[], answers: Answer[]) =>
        steps.map((s) => 'tap' in s ? 'tap' : `answer ${s.answer + 1} ${answers[s.answer]}`).join(', ');

    for (const taps of [1, 2, 3]) {
        it(`${taps} tap${taps === 1 ? '' : 's'}: every order of answers, each taken or refused`, async () => {
            let walked = 0;
            for (const steps of orders(taps)) {
                for (const answers of answerSets(taps)) {
                    const name = label(steps, answers);
                    const saveSetting = settingSaver();
                    let shown = true;
                    let nodeHolds = true;
                    let nodeTook = -1;
                    const made: { next: boolean; answer: () => void; result: Promise<SettingSaveResult>; answered: boolean }[] = [];
                    for (const step of steps) {
                        if ('tap' in step) {
                            const i = made.length;
                            const next = !shown;
                            let answer!: () => void;
                            const result = saveSetting({
                                key: 'notify_chat', before: shown, next, show: (v) => { shown = v; },
                                send: (one) => {
                                    expect(one, name).toEqual({ notify_chat: next });
                                    return new Promise((resolve, reject) => {
                                        answer = () => answers[i] === 'throws' ? reject(new Error('offline')) : resolve({ success: answers[i] === 'taken' });
                                    });
                                },
                            });
                            made.push({ next, answer, result, answered: false });
                            expect(shown, `${name}: the tap shows its value`).toBe(next);
                            continue;
                        }
                        const tap = made[step.answer];
                        const newerMade = made.length - 1 > step.answer;
                        tap.answer();
                        const result = await tap.result;
                        tap.answered = true;
                        if (answers[step.answer] === 'taken' && step.answer > nodeTook) { nodeTook = step.answer; nodeHolds = tap.next; }
                        const said = result.saved ? 'saved' : 'overtaken' in result ? 'overtaken' : 'refused';
                        expect(said, `${name}: answer ${step.answer + 1}`).toBe(answers[step.answer] === 'taken' ? 'saved' : newerMade ? 'overtaken' : 'refused');
                        const newest = made[made.length - 1];
                        expect(shown, `${name}: after answer ${step.answer + 1}`).toBe(newest.answered ? nodeHolds : newest.next);
                    }
                    expect(shown, `${name}: all answered`).toBe(nodeHolds);
                    walked += 1;
                }
            }
            expect(walked).toBe(orders(taps).length * 3 ** taps);
        });
    }
});

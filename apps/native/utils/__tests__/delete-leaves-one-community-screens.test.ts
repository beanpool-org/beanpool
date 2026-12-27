/**
 * Settings' Delete my account and the not-recognised screen's delete follow utils/delete-here.ts: the node
 * deletes the account at this community, and the key leaves the phone only at the member's last community (Marty,
 * 2026-09-29). The behaviour itself is in delete-leaves-one-community.test.ts.
 *
 * The screens cannot be rendered here (see vitest.config.ts): their wiring is read from their source.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

/** Code only: what a comment says is not what the screen does. */
const code = (s: string) => s.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const source = (rel: string) => code(fs.readFileSync(path.resolve(__dirname, '../../app', rel), 'utf-8'));
/** From `start` to the first `end` after it. */
function slice(s: string, start: string, end: string): string {
    const from = s.indexOf(start);
    expect(from, `missing: ${start}`).toBeGreaterThan(-1);
    const to = s.indexOf(end, from + start.length);
    expect(to, `missing after ${start}: ${end}`).toBeGreaterThan(from);
    return s.slice(from, to);
}

describe('Settings: Delete my account follows the plan', () => {
    const settings = () => source('(tabs)/settings.tsx');
    const asks = () => slice(settings(), 'async function handleDeleteAccount() {', '\n    }\n');
    const shows = () => slice(settings(), 'function showDeleteOutcome(plan: DeletePlan, outcome: DeleteOutcome) {', '\n    }\n');
    const finishes = () => slice(settings(), 'async function finishDeleteAtLast(plan: DeletePlan, choice: VaultCopyChoice) {', '\n    }\n');

    it('deletes through deleteAccountHere with the plan the page showed, after the lock, and wipes nothing itself', () => {
        const body = asks();
        expect(body).toContain('const plan = deletePlan;');
        expect(body).toContain('if (!identity || !plan || !typedToDelete(purgeConfirm, [nodeCallsign, identity.callsign])) return;');
        for (const whole of [body, shows(), finishes()]) {
            expect(whole).not.toContain('signOutOfThisPhone(');
            expect(whole).not.toContain('purgeAccountOnNode(');
        }
        // The lock is the last question: straight to the delete, with no pop-up between.
        const lock = body.indexOf('await authenticateUser(');
        const deletes = body.indexOf('showDeleteOutcome(plan, await deleteAccountHere(identity, plan));');
        expect(lock).toBeGreaterThan(-1);
        expect(deletes).toBeGreaterThan(lock);
        expect(body).not.toContain('Alert.alert(');
    });

    it('the key goes from the screen only when the phone was wiped; leaving one community keeps it', () => {
        const body = shows();
        const wiped = slice(body, "case 'wiped':", 'return;');
        expect(wiped).toContain('setIdentity(null);');
        for (const whole of [body, asks(), finishes()]) expect(whole.split('setIdentity(null)').length - 1).toBe(whole === body ? 1 : 0);
        const left = slice(body, "case 'left':", 'return;');
        expect(left).toContain("router.replace('/welcome');");
        const failed = slice(body, "case 'not-deleted':", 'return;');
        expect(failed).toContain("notDoneWords('phone', plan.hereName,");
    });

    it('a vault copy not removed: the member is told and chooses, and only their answer wipes the phone', () => {
        const stays = slice(shows(), "case 'vault-copy-stays':", 'return;');
        expect(stays).toContain('vaultCopyStaysWords(plan.hereName, outcome)');
        expect(stays).toContain(`{ text: t("Try Again"), onPress: () => { void finishDeleteAtLast(plan, 'try-again'); } }`);
        expect(stays).toContain(`{ text: t("Delete Anyway"), style: "destructive", onPress: () => { void finishDeleteAtLast(plan, 'delete-anyway'); } }`);
        // No third way out: closing it without an answer would leave a deleted account's key on the phone unexplained.
        expect(stays).toContain('{ cancelable: false }');
        expect(stays).not.toContain('setIdentity(null)');
        // The answer goes through delete-here.ts, and its outcome is shown as the delete's is (a second failure asks again).
        expect(finishes()).toContain('showDeleteOutcome(plan, await finishLastDelete(identity, choice));');
    });

    it("the page says what stays, and the button waits for the other communities' answers", () => {
        const s = settings();
        // The page itself, drawn over every plan: settings-words-render.test.ts.
        const page = code(fs.readFileSync(path.resolve(__dirname, '../../components/settings/DeleteAccountPage.tsx'), 'utf-8'));
        expect(page).toContain('disabled={busy || !plan || !typedToDelete(typed, names)}');
        // The plan is asked as the member opens the delete (the Delete my account row; the closed page's way in opens it the
        // same way, closed-account-reaches-delete.test.ts). Nothing else opens the page.
        const open = slice(s, 'const openDelete = () => {', '\n    };');
        expect(open).toContain("setPurgeConfirm('');");
        expect(open).toContain("setMode('delete');");
        expect(open).toContain('askDeletePlan();');
        expect(s.split("setMode('delete')").length - 1).toBe(1);
        expect(s).toMatch(/<Pressable [^>]*onPress=\{openDelete\}[^>]*>[\s\S]{0,400}?SIGN_OUT_WORDS\.deleteRow\)/);
    });
});

describe('node-mismatch: its delete takes the key only when no saved community keeps it', () => {
    const screen = () => source('node-mismatch.tsx');
    const start = () => slice(screen(), 'async function handleStartWipe() {', '\n    }\n');

    it('asks the other saved communities before the lock, and a community that keeps the key stops the delete', () => {
        const body = start();
        const asked = body.indexOf('await otherCommunitiesKeeping(nodeUrl, identity.publicKey)');
        const kept = body.indexOf('if (keeping.length > 0) {');
        const stopped = body.indexOf('setKeptBy(keeping);\n                return;');
        const lock = body.indexOf('readWordsBehindLock(');
        expect(asked).toBeGreaterThan(-1);
        expect(kept).toBeGreaterThan(asked);
        expect(stopped).toBeGreaterThan(kept);
        expect(lock).toBeGreaterThan(stopped);
        expect(body.indexOf('authenticateUser(')).toBeGreaterThan(stopped);
        // A check that failed removes nothing.
        const failed = slice(body, '} catch (e) {', '} finally {');
        expect(failed).toContain('return;');
    });

    it('offers to switch to the communities that keep the key, and no delete meanwhile', () => {
        const s = screen();
        const kept = slice(s, '{keptBy && keptBy.length > 0 && !showWipe && (', '{!showWipe ? (');
        // delete-here.ts stillKeptLine, said in the member's language (components/key-lines.ts; key-lines.test.ts holds the two).
        expect(kept).toContain('stillKeptWords(keptBy)');
        expect(kept).toContain('onPick={switchToNode}');
        expect(kept).not.toContain('handleStartWipe');
        expect(slice(s, '{!showWipe ? (', ') : (')).toContain('!keptBy?.length && (');
    });
});

describe('the members\' guide says what the screens do (PR #1303)', () => {
    const guide = () => fs.readFileSync(
        path.resolve(__dirname, '../../../../packages/beanpool-guide/content/settings/leaving-or-deleting.md'), 'utf-8');

    // 4128120538: the button is on the screen before any community is asked; tapping it asks them.
    it('node-mismatch: the delete button shows before the check, so the guide says tapping it asks first', () => {
        const s = source('node-mismatch.tsx');
        expect(slice(s, '{!showWipe ? (', ') : (')).toContain('!keptBy?.length && (');
        expect(guide()).toContain(
            'Tapping **Delete this account from this phone** first asks your other communities. It deletes only when none of them still has you.');
        expect(guide()).not.toContain('is offered only when none does');
    });

    // 4128119830: "does not answer" is true only because the purge gives up after PURGE_TIMEOUT_MS.
    it('a community that does not answer: the guide names the purge\'s own timeout', () => {
        const nodePost = fs.readFileSync(path.resolve(__dirname, '../node-post.ts'), 'utf-8');
        expect(nodePost).toMatch(/export const PURGE_TIMEOUT_MS = 20_000;/);
        expect(guide()).toContain(
            '- If the community refuses the delete, or does not answer within 20 seconds, nothing on the phone changes. The app says so, and you can try again.');
    });
});

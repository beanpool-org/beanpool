/**
 * Settings' one Show of the 12 words puts them away when the member leaves (PR #1205 review 4112404314).
 *
 * It asks the phone's lock, but once that had passed the words stayed drawn: only Hide put them away, and the Settings tab
 * stays mounted (no unmountOnBlur). A member who left with Back or another tab without tapping Hide left them on screen,
 * with Copy, for whoever next picked up the unlocked phone.
 *
 * - Leaving "Your way back in" (Back, another page) or the tab puts the words away, so the next Show asks the lock again.
 * - A check still answering when the member has left shows nothing.
 *
 * There were two reveals here until AS4 (Account Protection's, and View Recovery Phrase with a typed CONFIRM). Each had
 * these same rules; the one that is left is held to all of them. What a member sees is rendered in
 * settings-words-render.test.ts; here the wiring is read from the source, so no second way in can be added unseen.
 */
import { describe, it, expect } from 'vitest';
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
const count = (s: string, needle: string) => s.split(needle).length - 1;
const REASON = "Confirm it's you to show your 12 words.";

describe('Your way back in: Show my 12 words', () => {
    const putAway = () => slice(settings(), 'const putWordsAway = React.useCallback(() => {', '}, []);');
    const show = () => slice(settings(), 'const handleShowWords = async () => {', '\n    };\n');

    it('putting them away takes the words out of state and moves the turn on', () => {
        const body = putAway();
        expect(body).toContain('wordsTurnRef.current += 1;');
        expect(body).toContain('setShownWords(null);');
    });

    it('leaving the page puts them away: Back, or any other page', () => {
        expect(settings()).toMatch(/useEffect\(\(\) => \{\s*if \(mode !== 'protection'\) \{ putWordsAway\(\);/);
    });

    it('leaving the Settings tab puts them away (the tab stays mounted, so its state would otherwise stay)', () => {
        expect(settings()).toContain('useFocusEffect(React.useCallback(() => putWordsAway, [putWordsAway]));');
    });

    it('Hide puts them away the same way, and nothing else hides them half-way', () => {
        const s = settings();
        expect(s).toContain('onHide={putWordsAway}');
        // The one place they are cleared is putWordsAway: every way out takes the words and the turn.
        expect(count(s, 'setShownWords(null)')).toBe(1);
    });

    it('every Show asks the lock, and one that answers after the member left shows nothing', () => {
        const body = show();
        const turn = body.indexOf('const turn = wordsTurnRef.current;');
        const asked = body.indexOf(`await readWordsBehindLock(identity, t("${REASON}"))`);
        const left = body.indexOf('if (!words || turn !== wordsTurnRef.current) return;');
        const kept = body.indexOf('setShownWords(words)');
        const page = body.indexOf("setMode('protection')");
        expect(turn).toBeGreaterThan(-1);
        expect(asked).toBeGreaterThan(turn);
        expect(left).toBeGreaterThan(asked);
        expect(kept).toBeGreaterThan(left);
        expect(page).toBeGreaterThan(left);
        // The words reach the screen nowhere else.
        expect(settings().match(/setShownWords\((?!null\))/g)).toEqual(['setShownWords(']);
    });

    it('is the one door to them in Settings: the screen, the sign-out sheet and the delete page all open it', () => {
        const s = settings();
        expect(count(s, 'readWordsBehindLock(')).toBe(1);
        expect(count(s, 'onShow={() => void handleShowWords()}')).toBe(1);
        expect(count(s, 'onShowWords={() => void handleShowWords()}')).toBe(2);
        expect(count(s, 'handleShowWords')).toBe(4);
        // The words go to the one screen and to Copy, and no typed word stands in front of them.
        expect(count(s, 'words={shownWords}')).toBe(1);
        expect(s).not.toContain('CONFIRM');
    });
});

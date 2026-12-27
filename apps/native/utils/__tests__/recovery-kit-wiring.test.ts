/**
 * Where the recovery kit's buttons sit (components/RecoveryKitButtons.tsx): under the 12 words on the joining step's
 * Safety Backup and on Settings' two reveals, optional everywhere. The screens cannot be rendered here (see
 * vitest.config.ts): their wiring is read from their source.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

/** Code only: what a comment says is not what the screen does. */
const code = (s: string) => s.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const read = (rel: string) => code(fs.readFileSync(path.resolve(__dirname, '../..', rel), 'utf-8'));
function slice(s: string, start: string, end: string): string {
    const from = s.indexOf(start);
    expect(from, `missing: ${start}`).toBeGreaterThan(-1);
    const to = s.indexOf(end, from + start.length);
    expect(to, `missing after ${start}: ${end}`).toBeGreaterThan(from);
    return s.slice(from, to);
}
const count = (s: string, needle: string) => s.split(needle).length - 1;

describe('joining: the Safety Backup step', () => {
    const step = () => slice(read('app/welcome.tsx'), "if (mode === 'seedBackup' && pendingIdentity)", "if (mode === 'ownerCard' && pendingIdentity)");

    it('offers the kit for the words it shows, after the words', () => {
        const s = step();
        expect(s).toContain('<RecoveryKitButtons words={pendingWords}');
        expect(s.indexOf('<RecoveryKitButtons')).toBeGreaterThan(s.indexOf('</NoScreenCapture>'));
    });

    it('still lets the member go on with neither button pressed: Later waits only on its own request', () => {
        const s = step();
        // The step's one button: "Later" until a way back is kept, then Next or Let's go (S4, utils/join-steps.ts wayBackButton).
        const label = "button === 'later' ? t('Later')";
        const next = slice(s, '<Pressable', label);
        const nextBlock = s.slice(s.lastIndexOf('<Pressable', s.indexOf(label)), s.indexOf(label));
        expect(nextBlock).toContain('disabled={loading}');
        // How it Works left the path (S5). Since slice N1j the button hands over in one place (handOverFromWayBack): the
        // notifications screen where this phone shows it, then a claim's owner's card, every other join Home (afterTheAsk).
        expect(nextBlock).toContain('void handOverFromWayBack();');
        const after = slice(read('app/welcome.tsx'), 'function afterTheAsk() {', '\n    }\n');
        expect(after).toContain("setMode('ownerCard')");
        expect(after).toContain('void handleConfirmSeed();');
        expect(nextBlock).not.toMatch(/kit|Kit/);
        expect(nextBlock).not.toContain('seedConfirmed &&');
        expect(next.length).toBeGreaterThan(0);
    });

    it('keeps the words behind the screenshot block', () => {
        const s = step();
        const words = s.indexOf('{pendingWords ? pendingWords.map');
        expect(words).toBeGreaterThan(s.indexOf('<NoScreenCapture'));
        expect(s.indexOf('</NoScreenCapture>')).toBeGreaterThan(words);
        expect(s.indexOf('<NoScreenCapture')).toBeGreaterThan(-1);
    });
});

describe("Settings: the one place that shows the 12 words", () => {
    const screen = () => read('components/settings/WayBackScreen.tsx');

    it('offers the kit under the words, once, and Settings draws none of its own', () => {
        expect(count(screen(), '<RecoveryKitButtons')).toBe(1);
        expect(screen()).toContain('<RecoveryKitButtons words={words} colors={colors} onKept={() => onKept(true)} />');
        expect(read('app/(tabs)/settings.tsx')).not.toContain('<RecoveryKitButtons');
    });

    it('keeps the word grid behind the screenshot block', () => {
        expect(screen()).toMatch(/<NoScreenCapture>\s*(?:\{\/\*.*?\*\/\}\s*)?\{words\.map/);
    });
});

// Review of #3113 (tier A; the director's rule): the kit coming back is never "kept" (components/RecoveryKitButtons.tsx asks
// "Did you keep it somewhere safe?", and only Yes calls onKept: onboarding-components-words-render.test.ts). Every entry
// to the kit hands it a Yes that records "I still have my 12 words" for its account (utils/words-kept.ts sayWordsKept).
describe('every entry to the kit records a Yes the same way', () => {
    it('the joining step, and Settings\' "Your way back in" (where the Home card\'s Show my 12 words lands), pass onKept to sayWordsKept', () => {
        const welcome = slice(read('app/welcome.tsx'), "if (mode === 'seedBackup' && pendingIdentity)", "if (mode === 'ownerCard' && pendingIdentity)");
        expect(welcome).toContain('<RecoveryKitButtons words={pendingWords} colors={colors} onKept={keptFromKit} />');
        expect(slice(welcome, 'const keptFromKit = () => {', '};')).toContain('sayWordsKept(pendingIdentity, true)');
        const settings = read('app/(tabs)/settings.tsx');
        expect(count(settings, 'onKept={sayKept}')).toBe(1);
        expect(slice(settings, 'const sayKept = (kept: boolean) => {', '\n    };')).toContain('void sayWordsKept(who, kept).then(checkWayBack);');
    });

    // The parity read of D2 against D3 (row 3): the web's tick "I've saved these words" records words_kept when the member
    // carries it past Next (pages/WelcomePage.tsx); the phone's set only an analytics value, so a member who ticked on the
    // phone was still "not kept" on the account, and the reminder ran on every device.
    it('the tick "I\'ve saved these words", carried past Next, records it on the account the same way, and only when ticked', () => {
        const welcome = slice(read('app/welcome.tsx'), "if (mode === 'seedBackup' && pendingIdentity)", "if (mode === 'ownerCard' && pendingIdentity)");
        const next = slice(welcome, "recordOnboardingEvent('protection_choice'", 'void handOverFromWayBack();');
        expect(next).toContain('if (seedConfirmed) void sayWordsKept(pendingIdentity, true);');
        expect(count(next, 'sayWordsKept(')).toBe(1);
        // The tick itself only ticks: nothing is said until Next, so unticking first says nothing. But a Yes after the kit was said
        // already, and the tick taken off after it takes that back (review of #3537: a tick taken back is taken back everywhere).
        expect(count(welcome, 'onPress={onSavedTick}')).toBe(1);
        const tick = slice(welcome, 'const onSavedTick = () => {', '\n        };');
        expect(count(tick, 'sayWordsKept(')).toBe(1);
        expect(slice(tick, 'if (seedConfirmed && saidKeptOf.current === pendingIdentity.publicKey) {', '}')).toContain('sayWordsKept(pendingIdentity, false);');
        expect(tick).toContain('setSeedConfirmed(!seedConfirmed);');
        expect(count(welcome, 'saidKeptOf.current = pendingIdentity.publicKey;')).toBe(1);
        expect(slice(welcome, 'const keptFromKit = () => {', '};')).toContain('saidKeptOf.current = pendingIdentity.publicKey;');
    });

    it('the buttons call onKept only from the Yes, never from the kit\'s own result', () => {
        const buttons = read('components/RecoveryKitButtons.tsx');
        expect(count(buttons, 'onKept?.()')).toBe(1);
        expect(slice(buttons, 'testID="kit-kept-ask"', 'testID="kit-kept-yes"')).toContain('onKept?.()');
        expect(slice(buttons, 'const run = async', 'return (')).not.toContain('onKept?.(');
    });
});

describe('the buttons themselves', () => {
    it('log nothing and write nothing of their own: the file is made and deleted in utils/recovery-kit.ts', () => {
        const buttons = read('components/RecoveryKitButtons.tsx');
        const kit = read('utils/recovery-kit.ts');
        for (const src of [buttons, kit]) {
            expect(src).not.toMatch(/console\./);
            expect(src).not.toMatch(/AsyncStorage|SecureStore|writeAsStringAsync|Clipboard/);
        }
        expect(buttons).not.toMatch(/expo-print|expo-sharing|expo-file-system/);
        expect(buttons).toContain('KIT_FAILED_LINE');
    });

    it('hold at 320dp with 1.3x text: 48dp targets, labels that wrap', () => {
        const buttons = read('components/RecoveryKitButtons.tsx');
        expect(buttons).toContain('minHeight: 48');
        expect(buttons).not.toContain('numberOfLines');
        expect(buttons).toMatch(/btnText: \{ flexShrink: 1/);
    });
});

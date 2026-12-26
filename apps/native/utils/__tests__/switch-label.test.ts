/**
 * The rule for the words on an in-page switch (utils/switch-label.ts; DESIGN-looks-colour-roles §5.2): the emoji goes
 * first on a narrow screen, then two lines, then 15 % of shrink; text scaling is never switched off.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { SWITCH_LABEL_MIN_SCALE, narrowForSwitch, switchLabel, switchLines } from '../switch-label';

describe('the words on an in-page switch', () => {
    it.each([
        ['👫 Friends', true, 'Friends', 1],
        ['👫 Friends', false, '👫\u00a0Friends', 1],
        ['🏘️ Community', false, '🏘️\u00a0Community', 1],
        ['📚 How it works', true, 'How it works', 2],
        ['📚 How it works', false, '📚\u00a0How it works', 2],
        ['Diễn đàn', true, 'Diễn đàn', 2],
        ['Mga Mensahe', false, 'Mga Mensahe', 2],
        ['Groups', true, 'Groups', 1],
        ['コモンズ', true, 'コモンズ', 1],
    ])('%s (narrow: %s) is drawn "%s" on up to %i line(s)', (words, narrow, drawn, lines) => {
        expect(switchLabel(words, narrow)).toBe(drawn);
        expect(switchLines(drawn)).toBe(lines);
    });

    it('narrow is by the room for the member\'s text size', () => {
        expect(narrowForSwitch(320, 1)).toBe(true);
        expect(narrowForSwitch(412, 1.3)).toBe(true);
        expect(narrowForSwitch(360, 1)).toBe(false);
    });

    it.each([
        ['app/(tabs)/pulse.tsx', 'styles.laneTabText'],
        ['app/(tabs)/chats.tsx', 'styles.talkTabText'],
        ['app/(tabs)/people.tsx', 'styles.pillText'],
        ['app/public-profile.tsx', 'styles.tabText'],
        ['app/(tabs)/projects.tsx', 'styles.sectionTabText'],
        ['components/ChatFrameSwitch.tsx', 'styles.label'],
    ])('%s: its switch wraps before it shrinks, 15 %% at most, and follows the text size', (file, style) => {
        expect(SWITCH_LABEL_MIN_SCALE).toBe(0.85);
        const source = fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8');
        // Each <Text …> opening that is drawn in the switch's style (a `>` inside it belongs to `=>` or a comparison).
        const openings = source.split('<Text').slice(1).map((s) => s.slice(0, s.indexOf('</Text>'))).filter((s) => s.includes(`[${style},`));
        expect(openings.length, file).toBeGreaterThan(0);
        for (const text of openings) {
            expect(text).toContain('numberOfLines={switchLines(');
            expect(text).toContain('minimumFontScale={SWITCH_LABEL_MIN_SCALE}');
            expect(text).not.toContain('allowFontScaling={false}');
        }
    });

    // In a third of a 320 dp screen at 1.3× text, Malayalam's "Messages" would need 0.70 of its size and Tamil's
    // "Given (12)" 0.54 (measured with HarfBuzz): equal thirds cut them at the 0.85 floor. Sized by its name, with the
    // row free to wrap, each has the whole row if it needs it.
    it.each([
        ['app/(tabs)/pulse.tsx', 'laneBar', 'laneTab'],
        ['app/(tabs)/chats.tsx', 'talkBar', 'talkTab'],
        ['app/(tabs)/people.tsx', 'navRow', 'pill'],
        ['app/public-profile.tsx', 'tabBar', 'tab'],
    ])('%s: a tab is as wide as its name and the row wraps, so a long name is never cut', (file, row, tab) => {
        const source = fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8');
        const style = (name: string) => new RegExp(`\\n\\s+${name}: \\{([^}]*)\\}`).exec(source)?.[1] ?? '';
        expect(style(row), row).toContain("flexWrap: 'wrap'");
        expect(style(tab), tab).toContain('flexGrow: 1');
        expect(style(tab), tab).not.toMatch(/\bflex: |flexBasis|\bwidth: /);
    });
});

/**
 * The New Post sheet's sticky button and the post-type chooser on a small Android phone drawn edge to edge (phone walk,
 * 6 Dec 2026, Old_Phone_API_26: 480x854 at 240 dpi = 320 x 569 dp, three-button navigation bar of 48 dp, 130% text).
 *
 * 1. The sticky button ("📷 Add a photo", "Post Offer", …) ran ~36 px under the navigation bar: the sheet reaches the
 *    window's bottom edge and kept only 16 dp under its button. It now keeps the bar's height too, and with the keyboard up
 *    the KeyboardAvoidingView lifts by the keyboard less that strip (the keyboard's height counts the bar), so the button
 *    sits on the keyboard as before. The table runs the library's own padding formula (utils/screen-keyboard-offset.ts) for
 *    three-button, gesture, iPhone and no-bar phones, with the numbers the source hands it.
 * 2. An Offer picked from the Need door's ideas opened where the Need was left (scrolled to its Post button): the form now
 *    goes back to its top whenever it becomes another post (offerHere, putNeedBack).
 *    The form's own category sheet kept a fixed 32 dp under its list: its last category ("General") sat under the bar too.
 * 3. The chooser was taller than the screen and its title went under the status bar: it now keeps below the status bar,
 *    keeps Cancel above the navigation bar, and its choices scroll between them.
 *
 * The screens are not rendered for layout here (vitest runs in node, see vitest.config.ts): this reads their source for
 * the numbers and lays the column out with them.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { keyboardViewPadding } from '../screen-keyboard-offset';
import { SHEET_FOOTER_GAP, SHEET_TOP_GAP } from '../bottom-sheet-layout';

const NATIVE = path.join(__dirname, '..', '..');
const read = (rel: string) => fs.readFileSync(path.join(NATIVE, rel), 'utf8');
const LISTING = read('app/new-listing.tsx');
const CHOOSER = read('components/NewPostTypeSheet.tsx');

/** The text of a function declared as `const <name> = async? (…) => { … };` in the listing screen. */
function body(name: string): string {
    const start = LISTING.search(new RegExp(`const ${name} = (async )?\\(`));
    expect(start, name).toBeGreaterThan(-1);
    const end = LISTING.indexOf('\n    };\n', start);
    expect(end, name).toBeGreaterThan(start);
    return LISTING.slice(start, end);
}

describe('New Post: the sticky button stays above the navigation bar at rest and on the keyboard while typing', () => {
    // What the source hands the keyboard view and the sheet.
    const kav = LISTING.match(/<KeyboardAvoidingView\s+style=\{\[StyleSheet\.absoluteFill,[^\n]*\n\s+behavior="padding"\n\s+keyboardVerticalOffset=\{([^}]+)\}\n\s+>\n\s+<View style=\{\[styles\.sheet, styles\.composerSheet, \{ paddingBottom: ([^}]+) \}\]\}>/);

    it('hands the keyboard view the strip as a negative offset, and the sheet the strip under its button', () => {
        expect(kav, 'the composer keyboard view and its sheet, as the walk fix wrote them').not.toBeNull();
        expect(kav![1].trim()).toBe('-insets.bottom');
        expect(kav![2].trim()).toBe('16 + insets.bottom');
        // The button is the sheet's last child, after the scroll view: nothing else sits under it.
        const sheet = LISTING.slice(LISTING.indexOf('{/* Sticky Submit */}'));
        expect(sheet.indexOf('</View>')).toBeGreaterThan(sheet.indexOf('onPress={handleSubmit}'));
    });

    // dp. A window drawn edge to edge: the keyboard view (absoluteFill) spans it, from 0 to its height.
    const PHONES = [
        { name: 'Android 8, three buttons (the walk)', window: 569, bottom: 48, keyboard: 297 },
        { name: 'Android 14, gesture bar', window: 915, bottom: 24, keyboard: 340 },
        { name: 'iPhone, home indicator', window: 852, bottom: 34, keyboard: 336 },
        { name: 'no bar drawn over the app', window: 640, bottom: 0, keyboard: 260 },
    ];
    const offset = (bottom: number) => -bottom; // kav[1]
    const padUnder = (bottom: number) => 16 + bottom; // kav[2]

    for (const phone of PHONES) {
        it(`${phone.name}: at rest above the bar, typing right on the keyboard`, () => {
            // At rest: no lift. The button's bottom edge is the sheet's padding above the window's bottom.
            const restBottom = phone.window - padUnder(phone.bottom);
            expect(restBottom, 'at rest, above the bar').toBeLessThanOrEqual(phone.window - phone.bottom - 16);
            // Typing: the library lifts the sheet by its own formula; the keyboard's top is window - keyboard (bar counted).
            const lift = keyboardViewPadding({ frameY: 0, frameHeight: phone.window, windowHeight: phone.window, keyboardHeight: phone.keyboard, keyboardVerticalOffset: offset(phone.bottom) });
            const typingBottom = phone.window - lift - padUnder(phone.bottom);
            const keyboardTop = phone.window - phone.keyboard;
            expect(typingBottom, 'typing, above the keyboard').toBeLessThanOrEqual(keyboardTop);
            expect(keyboardTop - typingBottom, 'typing, not floating above it').toBe(16);
        });
    }

    it('its category sheet (an edge-to-edge Modal) ends its list above the bar too, never on a fixed 32', () => {
        expect(LISTING).toMatch(/<View style=\{\[styles\.categorySheet, \{ paddingBottom: Math\.max\(32, insets\.bottom \+ 16\) \}\]\}>/);
        expect(Math.max(32, 48 + 16)).toBeGreaterThanOrEqual(48 + 16); // the walk's phone: the last row 16 dp above the bar
    });

    it('before the fix the walk\'s phone hid the button under the bar: the table would catch it', () => {
        const phone = PHONES[0];
        const oldBottom = phone.window - 16; // paddingBottom 16, no inset
        expect(oldBottom).toBeGreaterThan(phone.window - phone.bottom);
    });
});

describe('New Post: the form starts at its top whenever it becomes another post', () => {
    it('an Offer from the Need door\'s ideas (offerHere) and the Need coming back (putNeedBack) scroll the form to its top', () => {
        for (const name of ['offerHere', 'putNeedBack']) {
            const fn = body(name);
            const restore = fn.indexOf('restoreDraft(');
            const top = fn.indexOf('scrollViewRef.current?.scrollTo({ y: 0, animated: false })');
            expect(restore, name).toBeGreaterThan(-1);
            expect(top, `${name} scrolls to the top after it fills the form`).toBeGreaterThan(restore);
        }
        // The ref is the form's own scroll view.
        expect(LISTING).toMatch(/<ScrollView ref=\{scrollViewRef\} \{\.\.\.keepCaretVisible\}/);
    });
});

describe('the post-type chooser fits the window: below the status bar, Cancel above the navigation bar, the choices scroll', () => {
    it('the frame keeps the insets and the sheet gives way', () => {
        expect(CHOOSER).toMatch(/style=\{\[styles\.actionSheetBackdrop, \{ paddingTop: insets\.top \+ SHEET_TOP_GAP \}\]\}/);
        expect(CHOOSER).toMatch(/style=\{\[styles\.actionSheetContainer, \{ paddingBottom: Math\.max\(36, insets\.bottom \+ SHEET_FOOTER_GAP\) \}\]\}/);
        expect(CHOOSER).toMatch(/actionSheetContainer: \{[^}]*flexShrink: 1,[^}]*\}/);
        expect(CHOOSER).toMatch(/actionSheetChoices: \{\s*flexGrow: 0,\s*flexShrink: 1,\s*\}/);
        expect(SHEET_TOP_GAP).toBeGreaterThan(0);
        expect(SHEET_FOOTER_GAP).toBeGreaterThan(0);
    });

    it('the choices (or Join to post) sit in the scroll view; the title above it and Cancel below it stay put', () => {
        const open = CHOOSER.indexOf('<ScrollView style={styles.actionSheetChoices}');
        const close = CHOOSER.indexOf('</ScrollView>', open);
        expect(open).toBeGreaterThan(-1);
        const inside = CHOOSER.slice(open, close);
        expect(inside).toContain('<ChoiceRows pick={pick} />');
        expect(inside).toContain('testID="new-post-join"');
        expect(CHOOSER.slice(0, open)).toContain("t('Create New Post')");
        expect(CHOOSER.slice(close)).toContain("accessibilityLabel={t('Cancel')}");
    });

    it('reads the insets only while it is up (the frame is the Modal\'s child), so a screen holding it reads none', () => {
        const sheet = CHOOSER.slice(CHOOSER.indexOf('export function NewPostTypeSheet'), CHOOSER.indexOf('function ChooserFrame'));
        expect(sheet).not.toMatch(/useSafeAreaInsets\(/);
        expect(sheet).toMatch(/<Modal[\s\S]*<ChooserFrame onClose=/);
    });
});

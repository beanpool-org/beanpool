/**
 * Home holds at the floor: 320dp wide with the phone's text at 1.3x (memory product-audience-small-screens; design §9).
 * Every line wraps or is cut to its lines, never clipped sideways; buttons and chips wrap to another row rather than
 * shrinking their words; every target is at least 48dp; the tab strip still holds six labelled tabs.
 *
 * Nothing here draws a frame (vitest.config.ts): the styles are read from the components themselves and the widths are a
 * model of flexbox, as sso-button-layout.test.ts does: a generous glyph width (0.62em for a bold Latin face, 0.72em for
 * capitals, 1.25em for an emoji) at 1.3x even where the app caps text at 1.2x. The emulator check at the floor is separate.
 */
import { describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

vi.mock('react-native', () => ({
    Platform: { OS: 'android' },
    StyleSheet: { create: <T,>(s: T) => s, hairlineWidth: 1 },
    View: 'View', Text: 'Text', Pressable: 'Pressable', Modal: 'Modal', ScrollView: 'ScrollView', Switch: 'Switch',
}));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: 'Icon' }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import { darkColors, lightColors } from '../../constants/colors';
import { contrastRatio } from '../readable-color';
import { QUIET_OPACITY } from '../../components/home/quiet';
import { POST_CATEGORIES } from '../../constants/categories';
import { MAX_FONT_SCALE } from '../../constants/responsive';
import { CAPTION_MAX_SCALE, HOME_GUTTER_DP, HOME_TARGET_DP, HOME_THUMB_DP, communityLinksStyle, homeStyles } from '../../components/home/HomeParts';
import { welcomeTileStyles } from '../../components/home/WelcomeTile';
import { communityWelcomeStyles } from '../../components/home/community-welcome-styles';
import { sheetStyles } from '../../components/home/sheet-parts';
import { STRIP_NAME_BASIS_DP, st as arrangeStyles } from '../../components/home/ArrangeParts';
import { ADD_CARD_DOT_DP, ADD_CARD_DOT_GAP_DP, ADD_CARD_FULL_NOTE, ADD_CARD_NOTE, addCardStyles } from '../../components/home/AddCardSheet';
import { cardRowName, HOME_HINT_LINE, NOT_ON_ACCOUNT_LINE, SEARCH_KIND_CHIPS, SEARCH_OFFLINE_LINE, SKY_NO_PLACE_LINE, SKY_PLACE_CHIPS, interestChips, pickerGroups, searchEmptyLine, searchFirstLine } from '../home-cards';
import { COMMUNITY_WELCOME_CARD_WORDS, COMMUNITY_WELCOME_MAX_CHARS, WELCOME_TILE_WORDS, welcomeTileLines, ARRANGE_WORDS, HOME_CARD_GROUPS, HOME_CARD_TYPES, HOME_DECIDE_CHOICES, HOME_SEARCH_KMS, HOME_TIPS, MOON_PHASE_NAMES, TIPS_ALL_SEEN, TIPS_DONT_SHOW, skyToday, tipsCaption, toolHomeCardTypes, word, type ToolManifest, PRICING_CATEGORIES, STARTER_OFFERS, starterSheet, t, INTEREST_IDS } from '@beanpool/core';
import { starter } from '../../components/home/StarterOffersSheet';
import { FAB_BAND_DP } from '../fab-band';
import { chatCardStyles } from '../../components/home/chat-parts';
import { marketTileStyles } from '../../components/home/market-tile-styles';
import { interestChipStyles } from '../../components/home/interest-chip-styles';
import { CHAT_CARD_WORDS } from '../home-chat';
import { notifyAskCardStyles } from '../../components/home/NotifyAskCard';
import { notifyOnceWords } from '@beanpool/core';

/** Every card's name as a member can see it: core's registry, and the worldwide community's words for the Market. */
import { tabLabelSize } from '../tab-label';

const CARD_NAMES = HOME_CARD_TYPES.flatMap(t => (t.globalName ? [t.name, t.globalName] : [t.name]));

const SCREEN = 320;
const FONT_SCALE = 1.3;
const s = homeStyles(lightColors) as unknown as Record<string, Record<string, unknown>>;
const num = (v: unknown) => (typeof v === 'number' ? v : 0);
const ic = interestChipStyles(lightColors) as unknown as Record<string, Record<string, unknown>>;
const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, '../..', rel), 'utf-8');

function textWidth(text: string, fontSize: number, opts: { scale?: number; caps?: boolean; letterSpacing?: number } = {}): number {
    const px = fontSize * (opts.scale ?? FONT_SCALE);
    return [...text].reduce((w, ch) => {
        if (/\p{Extended_Pictographic}/u.test(ch)) return w + 1.25 * px;
        return w + (opts.caps ? 0.72 : 0.62) * px + (opts.letterSpacing ?? 0);
    }, 0);
}
const longestWord = (text: string, fontSize: number, opts?: Parameters<typeof textWidth>[2]) =>
    Math.max(...text.split(/\s+/).filter(Boolean).map(w => textWidth(w, fontSize, opts)));

/** A card's inside at 320dp: the screen's gutters, the card's padding and its border. */
const CARD_INNER = SCREEN - 2 * num(s.card.marginHorizontal) - 2 * num(s.card.paddingHorizontal) - 2 * num(s.card.borderWidth);

describe('a card at 320dp × 1.3', () => {
    it('the inside of a card is what the design assumes (16dp gutters, 14dp padding)', () => {
        expect(CARD_INNER).toBe(258);
    });

    it('a caption\'s longest word fits beside the "…" and "Tune", at its own cap (§9: 11 pt caps, at most 1.2x)', () => {
        expect(CAPTION_MAX_SCALE).toBeLessThanOrEqual(MAX_FONT_SCALE);
        const menu = num(s.menuButton.width) + num(s.menuButton.marginRight);
        const tune = HOME_TARGET_DP;
        const room = CARD_INNER - menu - tune;
        for (const name of [...CARD_NAMES, 'The global community', tipsCaption({ position: 15, total: 15 })]) {
            const w = longestWord(name.toUpperCase(), num(s.caption.fontSize), { scale: CAPTION_MAX_SCALE, caps: true, letterSpacing: num(s.caption.letterSpacing) });
            expect(w, name).toBeLessThan(room);
        }
        // Long community names wrap to a second line rather than run under the "…".
        expect(s.caption.flex).toBe(1);
    });

    it('the Tips card (TIPS-DESIGN §5): every tip\'s longest word fits; Next and Read more share a row; "Don\'t show tips again" fits a line and may wrap, never cut', () => {
        // §5 guessed under 140dp; measured, the longest is "recognition," at about 145dp of the 258: one word never runs out.
        for (const t of HOME_TIPS) expect(longestWord(t.text, 15), t.id).toBeLessThan(CARD_INNER * 0.6);
        const button = (w: string) => textWidth(w, 14) + 2 * 16;
        expect(button('Next') + 8 + button('Read more')).toBeLessThan(CARD_INNER);
        expect(textWidth(TIPS_DONT_SHOW, num(s.linkText.fontSize))).toBeLessThan(CARD_INNER);
        const body = read('components/home/HomeCardBodies.tsx');
        const tips = body.slice(body.indexOf('export function TipsBody'));
        expect(tips).not.toMatch(/numberOfLines/);
        expect(tips).toMatch(/minHeight: HOME_TARGET_DP/);
        // The floating "+ ADD POST" steps aside for both bands (HomeParts.tsx FabAware).
        expect(tips).toMatch(/<FabAware id="tips:buttons"/);
        expect(tips).toMatch(/<FabAware id="tips:dont-show"/);
    });

    it('a listing row: the title beside the thumbnail keeps a long word; the OFFER/NEED badge rides on the second line', () => {
        const room = CARD_INNER - HOME_THUMB_DP - num(s.row.gap);
        expect(room).toBeGreaterThan(longestWord('Neighbourhood', num(s.rowLine.fontSize)));
        // The second line: the badge, then the price or category, which gives way first.
        const badge = textWidth('OFFER', num(s.badgeText.fontSize), { scale: 1.2, caps: true, letterSpacing: num(s.badgeText.letterSpacing) }) + 2 * num(s.badge.paddingHorizontal);
        expect(room - badge - num(s.subRow.columnGap)).toBeGreaterThan(longestWord('Education', num(s.rowSub.fontSize)));
        expect(s.subBeside.flexShrink).toBe(1);
        // The text takes what is left and may shrink rather than push anything out; it is cut to its lines.
        expect(s.rowText).toMatchObject({ flex: 1, minWidth: 0 });
        expect(s.badge.flexShrink).toBe(0);
        expect(s.thumb.flexShrink).toBe(0);
        const bodies = read('components/home/HomeCardBodies.tsx');
        expect(bodies).toMatch(/subBadge=\{<View style=\{\[s\.badge/);
    });

    it('every interest chip fits a card\'s width whole, so the grid wraps and no chip is cut (§9; Transport and Education too)', () => {
        const pad = 2 * num(ic.chip.paddingHorizontal) + 2 * num(ic.chip.borderWidth);
        // The 22 a server from #3408 I2 keeps, in the words the card draws (core's short word), starred: the widest each gets.
        const chips = interestChips({ interestIds: INTEREST_IDS });
        expect(chips).toHaveLength(22);
        for (const c of chips) {
            const w = textWidth(`${c.emoji} ${c.short} ★`, num(ic.chipText.fontSize)) + pad;
            expect(w, c.short).toBeLessThanOrEqual(CARD_INNER);
        }
        // A server from before it: the 17 categories, the same words.
        expect(interestChips(null).map(c => c.id)).toEqual(chips.filter(c => c.category).map(c => c.id));
        expect(ic.chips.flexWrap).toBe('wrap');
        expect(ic.chip.flexShrink).toBe(0);
        expect(ic.chip.maxWidth).toBe('100%');
        // The card draws exactly those chips in exactly those words (HomeCardBodies.tsx InterestsBody), never its own list.
        const body = read('components/home/HomeCardBodies.tsx');
        const interests = body.slice(body.indexOf('export function InterestsBody'), body.indexOf('export function DealsBody'));
        // Eight of them and More, by core's one rule over the chips passed in (slice SM7).
        expect(interests).toMatch(/foldInterestChips\(chips, /);
        expect(interests).toMatch(/\{drawn\.map\(c => \{/);
        expect(interests).toMatch(/const label = t\(c\.short\);/);
        expect(interests).not.toMatch(/POST_CATEGORIES|CATEGORY_META|categoryLabel/);
    });

    it('as tiles, three go across the card, each tall enough to tap, and a single word shrinks to fit rather than breaking', () => {
        const gap = num(ic.tiles.gap);
        const share = parseFloat(String(ic.tile.width)) / 100;
        expect(3 * share * CARD_INNER + 2 * gap).toBeLessThanOrEqual(CARD_INNER);
        expect(num(ic.chip.minHeight)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
        // Each chip's longest word, at the smallest the tile lets it shrink to (0.7), inside the tile.
        const room = share * CARD_INNER - 2 * num(ic.tile.paddingHorizontal) - 2 * num(ic.chip.borderWidth);
        for (const c of interestChips({ interestIds: [...INTEREST_IDS] })) {
            expect(longestWord(`${c.short} ★`, num(ic.tileText.fontSize) * 0.7), c.short).toBeLessThanOrEqual(room);
        }
        const body = read('components/home/HomeCardBodies.tsx');
        expect(body).toContain("numberOfLines={label.includes(' ') ? 2 : 1} adjustsFontSizeToFit minimumFontScale={0.7}");
    });

    it('buttons keep their words and wrap to another row (§9 "flexShrink: 0"), each fitting the card', () => {
        expect(s.buttonRow.flexWrap).toBe('wrap');
        expect(s.button.flexShrink).toBe(0);
        expect(s.button.maxWidth).toBe('100%');
        const pad = 2 * num(s.button.paddingHorizontal) + 2 * num(s.button.borderWidth);
        for (const label of ['Post an Offer', 'Invite someone', 'Open the Market', 'Open Chat', 'Try again', 'Connect']) {
            expect(textWidth(label, num(s.buttonText.fontSize)) + pad, label).toBeLessThanOrEqual(CARD_INNER);
        }
    });

    it('Find your community\'s actions on Home (H4) keep their words: whole on a row, or (the long one) wrapping inside its button, never cut', () => {
        const pad = 2 * num(s.button.paddingHorizontal) + 2 * num(s.button.borderWidth);
        for (const label of ['Communities near you', 'Start a community']) {
            expect(textWidth(label, num(s.buttonText.fontSize)) + pad, label).toBeLessThanOrEqual(CARD_INNER);
        }
        // Wider than a card at 1.3x: it takes two lines inside its button (the button's text has no line limit, and the
        // button is never wider than the card), each word whole. The on-device check at the floor is in the PR.
        const tell = 'Tell me when one starts here';
        expect(textWidth(tell, num(s.buttonText.fontSize)) + pad).toBeGreaterThan(CARD_INNER);
        expect(longestWord(tell, num(s.buttonText.fontSize)) + pad).toBeLessThanOrEqual(CARD_INNER);
        // "I'd help start one here" (the place circle) wraps the same way, each word whole.
        expect(longestWord("I'd help start one here", num(s.buttonText.fontSize)) + pad).toBeLessThanOrEqual(CARD_INNER);
        expect(read('components/home/HomeParts.tsx')).toMatch(/<Text style=\{\[s\.buttonText, primary && s\.buttonTextPrimary\]\}>\{text\}<\/Text>/);
        const body = read('components/home/FindCommunityBody.tsx');
        expect(body).toMatch(/<FabAware id="find:actions" style=\{s\.buttonRow\}>/);
        expect(body.match(/<HomeButton /g)).toHaveLength(5);
        // No touchable of its own below Home's floor: every action is a HomeButton (48dp).
        expect(body).not.toMatch(/<Pressable|minHeight: 44/);
    });

    it('The first week global lines (L3) fit beside the box; the limits sentence wraps with no limit', () => {
        const box = textWidth('☐', 18);
        const room = CARD_INNER - box - num(s.row.gap);
        for (const line of [
            'Choose a name',
            'Say roughly where you are',
            'Add a picture (a preset counts)',
            'Look at an example Ledger',
            'Post something free or for swap',
            'Say hello to someone near you',
        ]) {
            expect(longestWord(line, num(s.rowLine.fontSize)), line).toBeLessThan(room);
            expect(textWidth(line, num(s.rowLine.fontSize)), line).toBeLessThanOrEqual(2 * room);
        }
        const watch = "Tell me when a community starts here, or say you'd help start one";
        expect(longestWord(watch, num(s.rowLine.fontSize)), watch).toBeLessThan(room);
        expect(textWidth(watch, num(s.rowLine.fontSize)), watch).toBeLessThanOrEqual(4 * room);
        expect(read('components/home/HomeCardBodies.tsx')).toMatch(/lines=\{4\}/);
        expect(read('components/home/HomeCardBodies.tsx')).toMatch(/\{!!note && <Text style=\{\[s\.note, \{ marginTop: 4 \}\]\} testID="home-steps-limits">\{note\}<\/Text>\}/);
    });

    it('the empty Market at 320 dp (L3): words fit the 320 dp screen', () => {
        for (const line of ['Nothing within 250 km yet.', 'See what people post elsewhere ›']) {
            expect(longestWord(line, 14), line).toBeLessThan(CARD_INNER);
            expect(textWidth(line, 14), line).toBeLessThanOrEqual(2 * CARD_INNER);
        }
    });

    it('every target is at least 48dp (§8)', () => {
        expect(HOME_TARGET_DP).toBe(48);
        expect(num(s.row.minHeight)).toBeGreaterThanOrEqual(48);
        expect(num(s.link.minHeight)).toBeGreaterThanOrEqual(48);
        expect(num(s.button.minHeight)).toBeGreaterThanOrEqual(48);
        expect(num(s.chip.minHeight)).toBeGreaterThanOrEqual(48);
        expect(num(ic.chip.minHeight)).toBeGreaterThanOrEqual(48);
        expect(num(s.menuButton.width)).toBeGreaterThanOrEqual(48);
        expect(num(s.menuButton.height)).toBeGreaterThanOrEqual(48);
        expect(num(s.captionRow.minHeight)).toBeGreaterThanOrEqual(48);
    });

    it('the last card can scroll clear of "+ ADD POST": Home leaves at least the button\'s band under it', () => {
        const home = read('app/(tabs)/index.tsx');
        const pad = Number(/content: \{ paddingBottom: (\d+) \}/.exec(home)?.[1]);
        expect(pad).toBeGreaterThanOrEqual(FAB_BAND_DP);
    });

    it("the Market card's picture tiles (slice S8): two a row, OFFER/NEED in every language fits its photo, a price fits a line, nothing runs off sideways", () => {
        const m = marketTileStyles as unknown as Record<string, Record<string, unknown>>;
        // Two equal cells a row, each free to shrink: a long title can never push the row past the card.
        expect(m.cell).toMatchObject({ flex: 1, minWidth: 0 });
        const tile = (CARD_INNER - num(m.row.gap)) / 2;
        expect(tile).toBeGreaterThan(120);
        // The photo is the Market grid's 4:3, so a tile at the floor is about 93dp of picture.
        expect(num(m.photo.aspectRatio)).toBeCloseTo(4 / 3);
        expect(m.photo.overflow).toBe('hidden');
        // OFFER and NEED on the photo's corner, at the badge's own cap (1.2x), in each of the 25 languages.
        const words = [['OFFER', 'NEED']].concat(fs.readdirSync(path.resolve(__dirname, '../../words')).filter(f => f.endsWith('.json'))
            .map(f => JSON.parse(read(`words/${f}`)) as Record<string, string>).map(cat => [cat.OFFER, cat.NEED].filter(Boolean))).flat();
        expect(words.length).toBeGreaterThanOrEqual(2 * 25);
        const chipRoom = tile - 2 * num(m.chip.left);
        for (const w of words) {
            const chip = textWidth(w, num(s.badgeText.fontSize), { scale: 1.2, caps: true, letterSpacing: num(s.badgeText.letterSpacing) }) + 2 * num(s.badge.paddingHorizontal);
            expect(chip, w).toBeLessThan(chipRoom);
        }
        // A title word of ten letters fits a line whole; a longer one wraps inside itself at the edge (the title is cut to two lines).
        expect(longestWord('Wheelbarow', num(m.title.fontSize))).toBeLessThan(tile);
        expect(longestWord('Neighbourhood', num(m.title.fontSize))).toBeGreaterThan(tile);
        expect(m.title.flexShrink).toBeUndefined();
        // A price up to four figures fits a line whole; its distance ("· 2.5 km") may take the second.
        expect(textWidth('1,250 Beans', num(m.facts.fontSize))).toBeLessThan(tile);
    });
});

describe('Arrange at 320dp × 1.3 (DESIGN-home-layout-fable.md §3.2)', () => {
    const a = arrangeStyles as unknown as Record<string, Record<string, unknown>>;
    const home = read('app/(tabs)/index.tsx');
    const parts = read('components/home/HomeParts.tsx');

    it('the band keeps two 48dp targets, as it has with Tune and "…": a caption\'s longest word keeps its room, Stays here fits, and neither shrinks', () => {
        const room = CARD_INNER - HOME_TARGET_DP - (HOME_TARGET_DP + num(s.menuButton.marginRight));
        expect(room).toBeGreaterThanOrEqual(150);
        for (const name of [...CARD_NAMES, 'The global community']) {
            const w = longestWord(name.toUpperCase(), num(s.caption.fontSize), { scale: CAPTION_MAX_SCALE, caps: true, letterSpacing: num(s.caption.letterSpacing) });
            expect(w, name).toBeLessThan(room);
        }
        // A saved search's band leads with its kind, so the first of its two lines shows it however long the words.
        for (const q of ['organic free range eggs', 'x'.repeat(40)]) {
            const name = cardRowName({ type: 'search', settings: { q, kind: 'need' } });
            expect(name.startsWith('Needs · '), name).toBe(true);
            expect(textWidth('NEEDS · ', num(s.caption.fontSize), { scale: CAPTION_MAX_SCALE, caps: true, letterSpacing: num(s.caption.letterSpacing) }), name).toBeLessThan(room);
        }
        // Beside Stays here, at the same cap as the caption, the longest fixed caption keeps its longest word.
        const stays = textWidth(ARRANGE_WORDS.stays, num(s.stays.fontSize), { scale: CAPTION_MAX_SCALE });
        for (const name of ['Needs you', 'Find your community', 'Your community', 'The global community']) {
            expect(longestWord(name.toUpperCase(), num(s.caption.fontSize), { scale: CAPTION_MAX_SCALE, caps: true, letterSpacing: num(s.caption.letterSpacing) }), name).toBeLessThan(CARD_INNER - stays);
        }
        expect(s.captionTargets.flexShrink).toBe(0);
        expect(num(s.menuButton.width)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
        expect(num(s.menuButton.height)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
        // The last arrow reaches into the card's edge as the "…" does; the first stands clear of it.
        expect(s.arrowFirst.marginRight).toBe(0);
    });

    it('the bar and the not-on-your-account line keep their longest word, beside the screen\'s own gutters', () => {
        const inner = SCREEN - 2 * num(a.bar.paddingHorizontal);
        for (const line of [ARRANGE_WORDS.barDrag, NOT_ON_ACCOUNT_LINE]) expect(longestWord(line, num(a.barText.fontSize)), line).toBeLessThan(inner);
        // The gap under the bar is padding, so the bar's measured height (what the view moves down by) is the whole of what it adds.
        expect(a.bar.marginBottom).toBeUndefined();
        expect(num(a.bar.paddingBottom)).toBeGreaterThan(0);
    });

    describe('the strip of cards with nothing to show (DESIGN-home-arrange-in-place-fable.md §2.4)', () => {
        const STRIP = SCREEN - 2 * num(a.strip.marginHorizontal);
        const settings = Math.max(HOME_TARGET_DP, textWidth('Settings…', num(a.wordText.fontSize)));
        const remove = Math.max(HOME_TARGET_DP, textWidth('Remove', num(a.wordText.fontSize)));
        const pair = settings + num(a.words.columnGap) + remove;
        const savedSearchNames = ['organic free range eggs', 'x'.repeat(40)].map(q => cardRowName({ type: 'search', settings: { q, kind: 'need' } }));

        it('Settings… and Remove are 48dp targets that wrap whole, never shrink; the pair always fits the strip, under the name where it can\'t sit beside it', () => {
            expect(a.words.flexWrap).toBe('wrap');
            expect(a.words.flexShrink).toBe(0);
            expect(num(a.word.minHeight)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
            expect(num(a.word.minWidth)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
            expect(pair).toBeLessThan(STRIP);
            // The row wraps the pair under the name rather than squeeze either: the name asks for its basis, the pair keeps its size.
            expect(a.stripRow.flexWrap).toBe('wrap');
            expect(num(a.stripName.flexBasis)).toBe(STRIP_NAME_BASIS_DP);
            expect(a.stripName.flexShrink).toBe(1);
        });

        it('a card\'s name keeps its longest word: beside Remove alone on one row, and (whole) under it when Settings… is there too', () => {
            for (const name of [...CARD_NAMES, 'Needs · ' + 'x'.repeat(8)]) {
                const w = longestWord(name, num(a.stripNameText.fontSize));
                expect(w, name).toBeLessThan(STRIP_NAME_BASIS_DP);
                // Beside Remove only, where the type has no settings: the name keeps its basis.
                expect(STRIP_NAME_BASIS_DP + num(a.stripRow.columnGap) + remove, name).toBeLessThan(STRIP);
            }
            // With Settings… as well the pair goes under the name, which then has the strip's whole width.
            expect(STRIP_NAME_BASIS_DP + num(a.stripRow.columnGap) + pair).toBeGreaterThan(STRIP);
            // A saved search's name leads with its kind, so its first line shows it however long the words; they wrap, none clipped.
            for (const name of savedSearchNames) {
                expect(name.startsWith('Needs · '), name).toBe(true);
                expect(textWidth('Needs · ', num(a.stripNameText.fontSize))).toBeLessThan(STRIP);
            }
            expect(num(a.stripNameText.fontSize)).toBeGreaterThanOrEqual(15);
        });

        it('the heading and what a card would say keep their longest word; the heading stays', () => {
            expect(longestWord('Nothing to show now', num(a.stripHeading.fontSize))).toBeLessThan(STRIP);
            for (const line of [TIPS_ALL_SEEN, SKY_NO_PLACE_LINE]) expect(longestWord(line, num(a.stripNote.fontSize)), line).toBeLessThan(STRIP);
            expect(read('components/home/ArrangeParts.tsx')).toMatch(/<Text style=\{\[st\.stripHeading, \{ color: colors\.text\.secondary \}\]\} accessibilityRole="header"/);
        });
    });

    it('＋ Add a card and Reset to defaults fit whole on 48dp targets, and Done is the floating button\'s box, never stepping aside', () => {
        const inner = SCREEN - 2 * num(a.tile.marginHorizontal);
        expect(num(a.tile.minHeight)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
        expect(num(a.reset.minHeight)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
        expect(textWidth('＋ Add a card', num(a.wordText.fontSize))).toBeLessThan(inner);
        expect(textWidth('Reset to defaults', num(a.resetText.fontSize))).toBeLessThan(inner);
        expect(home).toMatch(/style=\{\[st\.fab, \{ backgroundColor: colors\.action\.fab, bottom: fabBottomDp\(insets\.bottom\) \}\]\} onPress=\{endArrange\} testID="home-arrange-done"/);
        expect(home).toMatch(/\{arrangeOn \? \(\s*\/\/ Done takes the floating button's place/);
        expect(parts).toMatch(/style=\{\(\{ pressed \}\) => \[s\.menuButton, dir === 'up' && s\.arrowFirst/);
    });

    it('a card\'s dimmed inside stays readable in both themes: its body, its secondary lines and its links keep 3:1 on the card (measured in e2e/arrange-320.mjs)', () => {
        // The design said 55 %; at 320dp the secondary lines and links read at 2.55:1 (light) and 2.81:1 (dark) there.
        expect(QUIET_OPACITY).toBeGreaterThanOrEqual(0.6);
        expect(QUIET_OPACITY).toBeLessThan(1);
        const blend = (fg: string, bg: string, a: number) => '#' + [1, 3, 5].map(i => Math.round(parseInt(fg.slice(i, i + 2), 16) * a + parseInt(bg.slice(i, i + 2), 16) * (1 - a)).toString(16).padStart(2, '0')).join('');
        for (const [theme, colors] of [['light', lightColors], ['dark', darkColors]] as const) {
            for (const [what, fg] of [['body', colors.text.body], ['secondary', colors.text.secondary], ['link', colors.text.link]] as const) {
                expect(contrastRatio(blend(fg, colors.surface.card, QUIET_OPACITY), colors.surface.card), `${theme} ${what}`).toBeGreaterThanOrEqual(3);
            }
        }
        // And it is dimmed: a quiet card is visibly not a live one.
        expect(contrastRatio(blend(lightColors.text.body, lightColors.surface.card, QUIET_OPACITY), lightColors.surface.card)).toBeLessThan(contrastRatio(lightColors.text.body, lightColors.surface.card));
    });

    it('Arrange adds only the bar and the strip to Home\'s height: a card is drawn exactly as on Home, and its band keeps its height', () => {
        // The fold is gone: no folded card or caption style, and a card's own style does not depend on Arrange.
        expect(s.cardFolded).toBeUndefined();
        expect(s.captionFolded).toBeUndefined();
        expect(parts).toMatch(/<View style=\{\[s\.card, accent && s\.cardAccent\]\} testID=\{testID\}>/);
        expect(parts).not.toMatch(/arrange && s\./);
        // The band: the two arrows are the same 48dp boxes "Tune" and the "…" are, in the same row, so the band's height does not change.
        expect(parts).toMatch(/style=\{\(\{ pressed \}\) => \[s\.menuButton, dir === 'up' && s\.arrowFirst, pressed && s\.pressed\]\}/);
        expect(num(s.menuButton.height)).toBe(HOME_TARGET_DP);
        expect(num(s.captionRow.minHeight)).toBe(HOME_TARGET_DP);
        // What it does add, at 320 x 569 with text at 1.3x: the bar (its lines, the drag's words since A4, and its gap) and a strip of
        // four cards (a heading; each row its name on two lines and the pair under it), well inside one and a half screens.
        const bar = Math.ceil(textWidth(ARRANGE_WORDS.barDrag, num(a.barText.fontSize)) / (SCREEN - 2 * num(a.bar.paddingHorizontal))) * num(a.barText.lineHeight) * FONT_SCALE + num(a.bar.paddingBottom);
        const row = 2 * num(a.stripNameText.lineHeight) * FONT_SCALE + 2 * 8 + HOME_TARGET_DP;
        const strip = (num(a.stripHeading.lineHeight) * FONT_SCALE + num(a.stripHeading.paddingBottom)) + 4 * row + num(a.strip.marginBottom);
        expect(bar + strip).toBeLessThan(569 * 1.5);
        expect(bar).toBeLessThan(0.25 * 569);
    });
});

describe('the picker at 320dp × 1.3 (CARD-FRAME §1.2, §1.4)', () => {
    const e = sheetStyles as unknown as Record<string, Record<string, unknown>>;
    const a = addCardStyles as unknown as Record<string, Record<string, unknown>>;
    const ADD = Math.max(num(a.add.minWidth), textWidth('Add', num(a.addText.fontSize)) + 2 * num(a.add.paddingHorizontal));
    const ON_HOME = textWidth('On Home', num(a.onHome.fontSize));
    const room = SCREEN - 2 * num(e.list.paddingHorizontal) - 2 * num(a.group.borderWidth) - 2 * num(a.group.paddingHorizontal) - num(a.row.gap) - Math.max(ADD, ON_HOME);
    const everyRow = () => {
        const local = pickerGroups({ profile: 'local', features: { beans: true, escrow: true, enterprises: true, invites: true, decisions: true } }, null, 'admin');
        const global = pickerGroups({ profile: 'global', features: { beans: false, escrow: false, enterprises: false, invites: false, decisions: false } }, null, null);
        return [...local.groups, ...global.groups].flatMap(g => g.rows);
    };

    it('the hue dot before a row\'s name (S2) is 10dp, never shrinks, and leaves the name at least 140dp at the floor', () => {
        expect(a.dot).toMatchObject({ width: 10, height: 10, flexShrink: 0 });
        expect(ADD_CARD_DOT_DP).toBe(10);
        expect(a.nameRow).toMatchObject({ flexDirection: 'row', alignItems: 'center', gap: ADD_CARD_DOT_GAP_DP });
        expect(a.name).toMatchObject({ flexShrink: 1, minWidth: 0 });
        const nameRoom = room - ADD_CARD_DOT_DP - ADD_CARD_DOT_GAP_DP;
        expect(nameRoom, 'name room beside the dot').toBeGreaterThanOrEqual(140);
        // Every name keeps its longest word (and the dot costs it nothing it had spare: the line below still has the whole room).
        for (const r of everyRow()) expect(longestWord(r.name, num(a.name.fontSize)), r.name).toBeLessThan(nameRoom);
    });

    it('every row\'s name and line keep their longest word beside a 48dp Add (or "On Home")', () => {
        expect(num(a.add.minHeight)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
        expect(num(a.add.minWidth)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
        expect(a.add.flexShrink).toBe(0);
        expect(a.rowText).toMatchObject({ flex: 1, minWidth: 0 });
        const rows = everyRow();
        expect(rows.length).toBeGreaterThan(10);
        for (const r of rows) {
            expect(longestWord(r.name, num(a.name.fontSize)), r.name).toBeLessThan(room);
            expect(longestWord(r.line, num(a.line.fontSize)), r.line).toBeLessThan(room);
        }
        for (const t of ['5 of 5 on Home', '3 of 3 on Home', TIPS_ALL_SEEN]) expect(longestWord(t, num(a.line.fontSize)), t).toBeLessThan(room);
    });

    it('every type in the registry is measured, whatever node lists it; the group headings and the notes fit', () => {
        for (const t of HOME_CARD_TYPES) expect(longestWord(t.line, num(a.line.fontSize)), t.id).toBeLessThan(room);
        const inner = SCREEN - 2 * num(e.list.paddingHorizontal);
        for (const g of HOME_CARD_GROUPS) {
            expect(textWidth(g.name.toUpperCase(), num(e.section.fontSize), { caps: true, letterSpacing: num(e.section.letterSpacing) }), g.name).toBeLessThan(inner);
        }
        for (const t of [ADD_CARD_NOTE, ADD_CARD_FULL_NOTE]) expect(longestWord(t, num(e.note.fontSize)), t).toBeLessThan(inner);
    });

    it("a tool's card (core's toolHomeCardTypes, spread into the registry) is measured like any other type: caption and picker row", () => {
        // Every registered tool's card is in the registry the walks above measure, so none goes unmeasured.
        const ids = HOME_CARD_TYPES.map(t => t.id);
        for (const t of toolHomeCardTypes()) expect(ids, t.id).toContain(t.id);
        // The first two tools' cards (DESIGN-tool-template-fable.md §3), measured before they land.
        const firstTwo = toolHomeCardTypes([
            { id: 'things', name: word('Tool shed'), homeCard: { line: word('Your things, and what is out.'), lines: () => [] } },
            { id: 'garden', name: word('Your garden'), homeCard: { line: word('What to sow and pick this week.'), lines: () => [] } },
        ] as unknown as ToolManifest[]);
        expect(firstTwo.map(t => t.id)).toEqual(['tool-things', 'tool-garden']);
        const captionRoom = CARD_INNER - num(s.menuButton.width) - num(s.menuButton.marginRight) - HOME_TARGET_DP;
        for (const t of firstTwo) {
            const caption = longestWord(t.name.toUpperCase(), num(s.caption.fontSize), { scale: CAPTION_MAX_SCALE, caps: true, letterSpacing: num(s.caption.letterSpacing) });
            expect(caption, t.id).toBeLessThan(captionRoom);
            expect(longestWord(t.name, num(a.name.fontSize)), t.id).toBeLessThan(room);
            expect(longestWord(t.line, num(a.line.fontSize)), t.id).toBeLessThan(room);
        }
    });
});

describe("a saved search's settings sheet at 320dp × 1.3 (CARD-FRAME §4, §5.2 item 20)", () => {
    it("every chip (kind, category, distance) fits the sheet's width on one line, and is a 48dp target", () => {
        const sheetInner = SCREEN - 2 * num((sheetStyles as unknown as Record<string, Record<string, unknown>>).list.paddingHorizontal);
        const labels = [
            ...SEARCH_KIND_CHIPS.map(k => k.label),
            'Any category', ...POST_CATEGORIES.map(c => `${c.emoji} ${c.label}`),
            'Any distance', ...HOME_SEARCH_KMS.map(k => `${k} km`),
        ];
        for (const l of labels) {
            const w = textWidth(l, num(s.chipText.fontSize)) + 2 * num(s.chip.paddingHorizontal) + 2 * num(s.chip.borderWidth);
            expect(w, l).toBeLessThan(sheetInner);
        }
        expect(num(s.chip.minHeight)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
        expect(HOME_TARGET_DP).toBeGreaterThanOrEqual(48);
        // The three kinds share one row at the floor, so "Both" reads as one choice of three.
        const row = SEARCH_KIND_CHIPS.reduce((w, k) => w + textWidth(k.label, num(s.chipText.fontSize)) + 2 * num(s.chip.paddingHorizontal) + 2, 0) + 2 * 8;
        expect(row).toBeLessThan(sheetInner);
        // The sheet scrolls: eighteen category chips and a keyboard don't fit 569dp at once.
        expect(read('components/home/CardSettingsSheet.tsx')).toMatch(/<ScrollView style=\{sheetStyles\.list\}/);
    });
});

describe('the frame\'s words on Home at 320dp × 1.3', () => {
    it('"Add a card ›" and "Arrange ›" each fit a row whole, wrap rather than clip, and each is its own 48dp target the floating button steps aside for', () => {
        const add = textWidth('Add a card ›', num(s.linkText.fontSize));
        const arrange = textWidth('Arrange ›', num(s.linkText.fontSize));
        expect(add).toBeLessThan(CARD_INNER);
        expect(arrange).toBeLessThan(CARD_INNER);
        // Where they don't fit side by side, a longer language, the row wraps (CARD-FRAME §1.1).
        expect(communityLinksStyle.flexWrap).toBe('wrap');
        expect(num(s.link.minHeight)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
        const body = read('components/home/HomeCardBodies.tsx');
        expect(body).toMatch(/<HomeLink id="community:add"/);
        expect(body).toMatch(/<HomeLink id="community:arrange"/);
    });

    it('the hint and the fewer-cards line keep their longest word beside the ✕; a saved search\'s lines fit the card', () => {
        const home = read('app/(tabs)/index.tsx');
        const hintText = Number(/hintText: \{ flex: 1, fontSize: (\d+)/.exec(home)?.[1]);
        const room = SCREEN - 2 * 16 - 12 - HOME_TARGET_DP;
        for (const t of [HOME_HINT_LINE]) expect(longestWord(t, hintText), t).toBeLessThan(room);
        // The offline and empty lines are notes; the first line is a strong row of at most 40 characters of words plus the
        // distance, which wraps at word breaks: its longest word (40 characters with no space is the worst case) still
        // has to be readable, so it is bounded like any row (HomeRow's two lines) and never put in the caption.
        const longest = 'x'.repeat(40);
        for (const t of [SEARCH_OFFLINE_LINE, searchEmptyLine('duck eggs', 25), searchFirstLine('duck eggs', 25)]) {
            expect(longestWord(t, num(s.note.fontSize)), t).toBeLessThan(CARD_INNER);
        }
        expect(searchFirstLine('eggs', 5)).toBe('eggs · within 5 km');
        expect(searchFirstLine('eggs', null)).toBe('eggs');
        expect(searchFirstLine(longest, 25).startsWith(longest)).toBe(true);
        expect(searchEmptyLine('eggs', 5)).toBe('No eggs within 5 km right now');
        expect(searchEmptyLine('eggs', null)).toBe('No eggs right now');
        const body = read('components/home/HomeCardBodies.tsx');
        // The first line is a HomeRow (bounded to its lines), the rows the Market card's own, and See more a HomeLink (≥ 48 dp).
        expect(body).toMatch(/<HomeRow colors=\{colors\} text=\{first\}/);
        expect(body).toMatch(/<MarketRow key=\{p\.id\} p=\{p\}[^\n]*home-search-row-/);
        expect(body).toMatch(/<HomeLink id="search:more"/);
        expect(num(s.link.minHeight)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
    });
});

describe('sun and moon at 320dp × 1.3 (CARD-FRAME §4, slice F5)', () => {
    const e = sheetStyles as unknown as Record<string, Record<string, unknown>>;
    const body = read('components/home/HomeCardBodies.tsx');
    const sky = body.slice(body.indexOf('export function SkyBody'), body.indexOf('export function SearchBody'));

    it('its line wraps at word breaks and is never cut: every word of every kind of line fits the card, and the line is unbounded', () => {
        // The widest lines it can say: each phase at 100%, two-digit hours, a day with one of the two, polar days and nights.
        const lines = Object.values(MOON_PHASE_NAMES).flatMap(name => [
            `\u{1F316} ${name}, 100% · Sunrise 12:21 · Sunset 23:59`,
            `\u{1F316} ${name}, 100% · Sunrise 1:32 · No sunset today`,
            `\u{1F316} ${name}, 100% · No sunrise today · Sunset 12:42`,
            `\u{1F316} ${name}, 100% · Sun down all day`,
        ]);
        const size = num(s.rowLine.fontSize);
        for (const line of lines) expect(longestWord(line, size), line).toBeLessThan(CARD_INNER);
        // The whole line is wider than a card at the floor, so it must be allowed to wrap: no numberOfLines on it.
        expect(textWidth(lines[0], size)).toBeGreaterThan(CARD_INNER);
        expect(sky).toMatch(/<Text style=\{\[s\.rowLine, s\.rowStrong\]\}>\{sky\.text\}<\/Text>/);
        expect(sky).not.toMatch(/numberOfLines/);
        // Nothing on it to tap, so nothing for "+ ADD POST" to cover; its words are one label for a screen reader.
        expect(sky).not.toMatch(/Pressable|HomeLink|HomeButton|onPress/);
        expect(sky).toMatch(/accessibilityLabel=\{sky\.label\}/);
        expect(skyToday({ lat: -28.55, lng: 153.5 }, Date.parse('2026-12-21T02:00Z')).label).not.toMatch(/\p{Extended_Pictographic}/u);
    });

    it("the sheet's place chips fit, each chip a 48dp target whole on a row", () => {
        const pad = 2 * num(s.chip.paddingHorizontal) + 2 * num(s.chip.borderWidth);
        for (const c of SKY_PLACE_CHIPS) expect(textWidth(c.label, num(s.chipText.fontSize)) + pad, c.label).toBeLessThanOrEqual(CARD_INNER);
        expect(num(s.chip.minHeight)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
    });
});

describe("the Decide card's settings sheet at 320dp × 1.3 (My votes)", () => {
    it('its three chips share a row or wrap whole, each a 48dp target; the line under the chosen one wraps at word breaks inside the sheet', () => {
        const sheetInner = SCREEN - 2 * num((sheetStyles as unknown as Record<string, Record<string, unknown>>).list.paddingHorizontal);
        const pad = 2 * num(s.chip.paddingHorizontal) + 2 * num(s.chip.borderWidth);
        expect(HOME_DECIDE_CHOICES.map(c => c.show)).toEqual(['counts', 'open', 'mine']);
        for (const c of HOME_DECIDE_CHOICES) {
            expect(textWidth(c.label, num(s.chipText.fontSize)) + pad, c.label).toBeLessThan(sheetInner);
            // The note's longest word, at its 13 pt, beside nothing: it wraps, never clips.
            expect(longestWord(c.note, 13), c.note).toBeLessThan(sheetInner);
            expect(`${c.label} ${c.note}`).not.toMatch(/lock|earn|tier|level|Ʀ/i);
        }
        expect(num(s.chip.minHeight)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
        expect(s.chips.flexWrap).toBe('wrap');
        const sheet = read('components/home/CardSettingsSheet.tsx');
        // Its note is not cut to a line count, and it sits inside the sheet's scrolling list.
        expect(sheet).toMatch(/testID="card-settings-show-note"/);
        expect(sheet.slice(sheet.indexOf('card-settings-show-note') - 200, sheet.indexOf('card-settings-show-note') + 200)).not.toMatch(/numberOfLines/);
    });
});

describe('the tab strip: Home · Market · Map · Chat · Commons · Ledger', () => {
    const layout = read('app/(tabs)/_layout.tsx');
    const screens = [...layout.matchAll(/<Tabs\.Screen\s+name="([^"]+)"([\s\S]*?)\/>\s*(?=<Tabs\.Screen|\{\/\*|<\/Tabs>)/g)].map(m => ({ name: m[1], body: m[2] }));
    /**
     * The strip for a reader: a tab with no `href: null` is on it; one hidden by the node's features (`hiddenTabs`) counts as on
     * it (the strip is measured at its fullest); one switched by `visitorForum` (slice F7: the visitors' Forum in Chat's place
     * on the global community) by that switch. Anything else with `href: null` is off it.
     */
    const stripFor = (visitorForum: boolean) => screens.filter(x => {
        const switched = /\.\.\.\(visitorForum \? (\{ href: null \}|\{\}) : (\{\}|\{ href: null \})\)/.exec(x.body);
        if (switched) return (visitorForum ? switched[1] : switched[2]) === '{}';
        return !/href: null/.test(x.body) || /hiddenTabs\.includes/.test(x.body);
    });
    const onStrip = stripFor(false);
    // Each tab's name is a word() in the layout's TAB table, drawn through t() (in English, the name itself).
    const tabTable = layout.slice(layout.indexOf('const TAB = {'), layout.indexOf('};', layout.indexOf('const TAB = {')));
    const TAB_NAMES = Object.fromEntries([...tabTable.matchAll(/(\w+): word\('([^']+)', 'tab'\),/g)].map(m => [m[1], m[2]]));
    /** The English of the label a tab draws: `<TabItem label={t(TAB.x)}`. */
    const labelOf = (body: string) => TAB_NAMES[/<TabItem label=\{t\(TAB\.(\w+)\)\}/.exec(body)?.[1] ?? ''];

    it('six labelled tabs in the design\'s order; Pulse, People and Settings are routes off the strip', () => {
        expect(onStrip.map(x => x.name)).toEqual(['index', 'market', 'map', 'chats', 'projects', 'ledger']);
        // A visitor on the global community: still six at most, the Forum (read only) where Chat was (slice F7).
        expect(stripFor(true).map(x => x.name)).toEqual(['index', 'market', 'map', 'visitor-forum', 'projects', 'ledger']);
        expect(screens.find(x => x.name === 'pulse')!.body).toMatch(/href: null/);
        expect(screens.find(x => x.name === 'people')!.body).toMatch(/href: null/);
        expect(screens.find(x => x.name === 'settings')!.body).toMatch(/href: null/);
        expect(labelOf(screens.find(x => x.name === 'index')!.body)).toBe('Home');
        expect(screens.find(x => x.name === 'index')!.body).toMatch(/tabBarButtonTestID: 'tab-home'/);
    });

    it('the Market\'s tab still carries the deals count, and still answers to tab-market', () => {
        const market = screens.find(x => x.name === 'market')!.body;
        // Lit on the Market and while the Pulse its door opens is open (utils/pulse-door.ts, DESIGN-pulse-home-fable.md §3.1).
        expect(market).toMatch(/const lit = marketTabLit\(focused, pathname\);/);
        expect(market).toMatch(/<TabItem label=\{t\(TAB\.market\)\} icon="🤝" focused=\{lit\} color=\{lit \? colors\.accent\.primary : color\} count=\{dealsCount\} \/>/);
        expect(labelOf(market)).toBe('Market');
        expect(market).toMatch(/tabBarButtonTestID: 'tab-market'/);
        // The count is the same rule as the Market's own pill (MyDealsSheet usePendingDealsCount), set from the database.
        expect(layout).toMatch(/setDealsCount\(active\)/);
    });

    it('"Home" is no wider than "Commons", the label measured to fit at 320dp at the strip\'s 11', () => {
        // Sized by the screen, not the text setting (utils/tab-label.ts): 11 dp at 320.
        expect(layout).toMatch(/allowFontScaling=\{false\}/);
        expect(tabLabelSize(320, 6)).toBe(11);
        const labels = onStrip.map(x => labelOf(x.body));
        expect(labels).toEqual(['Home', 'Market', 'Map', 'Chat', 'Commons', 'Ledger']);
        // The visitors' Forum tab draws the forum's own word (core FORUM_HOME_WORDS.name, "Forum").
        expect(screens.find(x => x.name === 'visitor-forum')!.body).toMatch(/<TabItem label=\{t\(FORUM_HOME_WORDS\.name\)\}/);
        for (const l of [...labels, 'Forum']) expect(textWidth(l!, 11, { scale: 1 })).toBeLessThanOrEqual(textWidth('Commons', 11, { scale: 1 }));
    });
});

describe('new fixed strings at 320dp x 1.3 (Home slice W5)', () => {
    it('none of the new fixed strings has a clipped word (measured at 320dp and 1.3x text)', () => {
        const strings = [
            'All deals ›',
            'Deal · with Ana',
            'Deal',
            'waiting on you',
            'waiting on them',
            'waiting on you · 2h ago',
            'waiting on them · 1d ago',
            'Balance 340 Beans · 3 keepers',
            'This month: 5 trades · +120 in · −60 out',
            'This month (partial): 5 trades · +120 in · −60 out',
            'Latest: +12 Beans from Ana · 2h ago',
            'Latest: −20 Beans to Ana · 2h ago',
            'Latest: −5 Beans to the Commons · 2h ago',
            'Latest: +50 Beans from a deal · 2h ago',
            'Latest: −60 Beans · 2h ago',
            '1 request to approve',
            '3 requests to approve',
            'Poll: Market on Sundays?',
            'You voted',
            'Not yet',
            '🔒 Message',
            'Decide ›',
            'Commons pot 310 Beans',
            '81 members · 4 joined this week',
            '23 trades this month · Commons pot 310 Beans',
            '37 listings · 3 events coming up',
            'by Riverside Ceramics · 3h ago',
        ];
        for (const str of strings) {
            expect(longestWord(str, num(s.rowLine.fontSize)), str).toBeLessThan(CARD_INNER);
            expect(longestWord(str, num(s.rowSub.fontSize)), str).toBeLessThan(CARD_INNER);
        }
    });
});

describe('the starter sheet at 320dp × 1.3 (cold start O2: What could you offer?)', () => {
    const e = sheetStyles as unknown as Record<string, Record<string, unknown>>;
    const st = starter as unknown as Record<string, Record<string, unknown>>;
    const CHEVRON = 22;
    /** A row's text beside the emoji and the chevron, inside the group's border and padding. */
    const room = SCREEN - 2 * num(e.list.paddingHorizontal) - 2 * num(st.group.borderWidth) - 2 * num(st.group.paddingHorizontal)
        - num(st.icon.width) - CHEVRON - 2 * num(s.row.gap);
    const drafts = PRICING_CATEGORIES.flatMap(c => STARTER_OFFERS[c.id].map(o => o.title));

    it('a row is one 48dp target: the emoji and the chevron never shrink, the text takes what is left', () => {
        expect(num(s.row.minHeight)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
        expect(s.rowText).toMatchObject({ flex: 1, minWidth: 0 });
        expect(st.icon).toMatchObject({ flexShrink: 0 });
        expect(room).toBeGreaterThanOrEqual(180);
    });

    it('all 51 draft titles keep their longest word in the room beside the emoji and the chevron', () => {
        expect(drafts).toHaveLength(51);
        for (const title of drafts) expect(longestWord(t(title), num(s.rowLine.fontSize)), title).toBeLessThan(room);
    });

    it('every price line keeps its longest word, however large the figure', () => {
        for (const price of ['Free', '99999 Beans', '99999 Beans an hour']) expect(longestWord(price, num(s.rowSub.fontSize)), price).toBeLessThan(room);
    });

    it('the heading wraps beside Cancel, and the note and "Something else" fit', () => {
        const sheet = starterSheet([], { beans: true, guide: null });
        const cancel = Math.max(num(e.done.minWidth), textWidth(t('Cancel'), num(e.doneText.fontSize)) + 2 * num(e.done.paddingHorizontal));
        const headingRoom = SCREEN - num(e.head.paddingLeft) - num(e.head.paddingRight) - cancel;
        expect(longestWord(sheet.title, num(e.title.fontSize)), sheet.title).toBeLessThan(headingRoom);
        expect(longestWord(sheet.note, num(e.note.fontSize)), sheet.note).toBeLessThan(SCREEN - 2 * num(e.list.paddingHorizontal));
        expect(longestWord(sheet.other.title, num(s.rowLine.fontSize)), sheet.other.title).toBeLessThan(room);
        expect(num(e.done.minHeight)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
    });

    it('the sheet draws rows that wrap to three lines, never one line cut off, and its keyboard is nobody\'s: it has no input', () => {
        const source = read('components/home/StarterOffersSheet.tsx');
        expect(source).not.toMatch(/TextInput|KeyboardProvider/);
        expect(source).toMatch(/<ScrollView contentContainerStyle=\{sheetStyles\.list\}>/);
        expect(source).toMatch(/lines=\{3\}/);
    });
});

describe('"A chat" at 320dp × 1.3 (DESIGN-home-chosen-chat-fable.md §2, slice C2)', () => {
    const c = chatCardStyles as unknown as Record<string, Record<string, unknown>>;
    const sheetInner = SCREEN - 2 * num((sheetStyles as unknown as Record<string, Record<string, unknown>>).list.paddingHorizontal);

    it('the name wraps to its lines and the new count wraps under it, never squeezed: each fits the card whole', () => {
        expect(c.head.flexWrap).toBe('wrap');
        expect(c.name.flexShrink).toBe(1);
        expect(c.name.maxWidth).toBe('100%');
        expect(c.pill.flexShrink).toBe(0);
        // A long name's longest word, and the widest count a chat shows ("999 new"), each fit the card's inside.
        expect(longestWord('Ana Castellanos-Whitfield 🔕', num(c.name.fontSize))).toBeLessThanOrEqual(CARD_INNER);
        expect(textWidth('999 new', num(c.pillText.fontSize)) + 2 * num(c.pill.paddingHorizontal)).toBeLessThanOrEqual(CARD_INNER);
    });

    it('every line the card can say keeps its longest word in the card; the body is a 48dp target', () => {
        for (const line of [...Object.values(CHAT_CARD_WORDS), SEARCH_OFFLINE_LINE, "🔒 This message couldn't be verified, so it isn't shown."]) {
            expect(longestWord(t(line as never), num(c.line.fontSize)), line).toBeLessThanOrEqual(CARD_INNER);
        }
        expect(num(c.body.minHeight)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
        // Pick a chat and Remove are Home's own buttons (the row that wraps, above).
        const pad = 2 * num(s.button.paddingHorizontal) + 2 * num(s.button.borderWidth);
        for (const label of [CHAT_CARD_WORDS.pick, 'Remove']) expect(textWidth(t(label as never), num(s.buttonText.fontSize)) + pad, label).toBeLessThanOrEqual(CARD_INNER);
    });

    it('a settings row is a 48dp target; its name wraps and "On Home" or the time wraps under it, each fitting the sheet', () => {
        expect(num(c.pickRow.minHeight)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
        expect(c.pickRow.flexWrap).toBe('wrap');
        expect(c.pickName.flexShrink).toBe(1);
        expect(c.pickWhen.flexShrink).toBe(0);
        const room = sheetInner - 2 * num(c.pickRow.paddingHorizontal) - 2 * num(c.pickRow.borderWidth);
        expect(longestWord('📅 Neighbourhood working-bee', num(c.pickName.fontSize))).toBeLessThanOrEqual(room);
        for (const right of ['On Home', '15 Oct', '59m ago']) expect(textWidth(right, num(c.pickWhen.fontSize)), right).toBeLessThanOrEqual(room);
    });
});

// The WELCOME TO BEANPOOL! tile at the floor (scratch/fable-design/DESIGN-onboarding-home-landing-fable.md §4.4, slice S5;
// it replaces D2's links-only Welcome card): the title 28 heavy in capitals, the facts 16 beside a 34 dp badge, two buttons
// that sit side by side where they fit and stack at 320 dp and 1.3x text, each a 48 dp target; after seven days one band
// with its × (48 dp). The model is this file's (glyph widths at 1.3x); the pixels are the emulator walk's.
describe('the welcome tile at 320dp × 1.3 (S5)', () => {
    const w = welcomeTileStyles as unknown as Record<string, Record<string, unknown>>;
    const TILE_INNER = SCREEN - 2 * num(w.tile.marginHorizontal) - 2 * num(w.tile.paddingHorizontal);
    const words = (s: string) => t(s as never);

    it('sits in Home\'s gutters, like every card', () => {
        expect(w.tile.marginHorizontal).toBe(HOME_GUTTER_DP);
        expect(w.band.marginHorizontal).toBe(HOME_GUTTER_DP);
        expect(TILE_INNER).toBe(256);
    });

    it('the title\'s longest word fits in capitals at the app\'s font cap, and it wraps rather than shrinks', () => {
        const title = words(WELCOME_TILE_WORDS.title).toUpperCase();
        expect(w.title.textTransform).toBe('uppercase');
        expect(longestWord(title, num(w.title.fontSize), { scale: MAX_FONT_SCALE, caps: true })).toBeLessThanOrEqual(TILE_INNER);
    });

    it('the line that opens How Beans work is a full target, whatever its words take', () => {
        expect(w.factDoor.minHeight).toBe(HOME_TARGET_DP);
        const src = read('components/home/WelcomeTile.tsx');
        expect(src).toContain('[welcomeTileStyles.fact, welcomeTileStyles.factDoor, pressed &&');
    });

    it('every fact line keeps its longest word beside its badge, for Beans on, Beans off and the global community', () => {
        const room = TILE_INNER - num(w.badge.width) - num(w.fact.columnGap);
        const all = [
            ...welcomeTileLines({ profile: 'local', beans: true }),
            ...welcomeTileLines({ profile: 'local', beans: false }),
            ...welcomeTileLines({ profile: 'global', beans: false }),
        ];
        for (const l of all) expect(longestWord(l.text, num(w.factText.fontSize)), l.text).toBeLessThanOrEqual(room);
        expect(w.factText.flex).toBe(1);
    });

    it('the two buttons are 48 dp targets that stack at 320 dp (side by side only where both fit their basis)', () => {
        expect(num(w.button.minHeight)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
        expect(w.buttons.flexWrap).toBe('wrap');
        // Two bases and the gap are wider than the tile's inside at 320 dp, so they stack, each the whole width.
        expect(2 * num(w.button.flexBasis) + num(w.buttons.gap)).toBeGreaterThan(TILE_INNER);
        for (const label of [words(WELCOME_TILE_WORDS.tour), words(WELCOME_TILE_WORDS.gotIt), t('Pick up the tour at step {step} ›', { step: 7 })]) {
            expect(longestWord(label, num(w.buttonText.fontSize)), label).toBeLessThanOrEqual(TILE_INNER - 2 * num(w.button.paddingHorizontal));
        }
    });

    it('the band after seven days: its words beside a 48 dp ×, and the band itself a 48 dp target', () => {
        expect(num(w.bandOpen.minHeight)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
        expect(num(w.bandX.minWidth)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
        const room = SCREEN - 2 * HOME_GUTTER_DP - num(w.bandX.minWidth) - num(w.bandOpen.paddingLeft) - num(w.bandOpen.paddingRight);
        expect(longestWord(t('Welcome to BeanPool ›'), num(w.bandText.fontSize))).toBeLessThanOrEqual(room);
    });

    it('words sit on the emerald ground and the gold button only, each at 4.5:1 or more, the same in light and dark', () => {
        for (const c of [lightColors, darkColors]) {
            expect(contrastRatio(c.text.onBrand, c.brand.fill)).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(c.text.onBrand, c.brand.fillPressed)).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(c.text.onGold, c.feedback.warning.solid)).toBeGreaterThanOrEqual(4.5);
        }
        // The fills are one value in every set (§4.4): the same tile in light and dark.
        expect(lightColors.brand.fill).toBe(darkColors.brand.fill);
        expect(lightColors.feedback.warning.solid).toBe(darkColors.feedback.warning.solid);
    });
});

// The community's own welcome (DESIGN-onboarding-home-landing-fable.md §4.1 item 2, §4.5; slice S7): a Home card with a clay
// band, "FROM {COMMUNITY}" beside its 48 dp ×, the owners' words (280 characters at most, no line limit, any script), the
// inviter's line beside "Say hello ›", the owner's prompt and the count. The pixels are the emulator walk's and
// e2e/community-welcome-320.mjs's.
describe("the community's welcome at 320dp × 1.3 (S7)", () => {
    const cw = communityWelcomeStyles as unknown as Record<string, Record<string, unknown>>;
    const words = (s: string) => t(s as never);

    it('the caption\'s longest word fits beside the 48 dp ×, at the caption\'s own cap; a long community name wraps under it', () => {
        expect(num(cw.x.width)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
        expect(num(cw.x.height)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
        const room = CARD_INNER - num(cw.x.width) - num(cw.x.marginRight);
        for (const caption of [t('From {community}', { community: 'Riverside' }), words(COMMUNITY_WELCOME_CARD_WORDS.captionUnnamed), t('From {community}', { community: 'Upper Riverside Valley Neighbours' })]) {
            const w = longestWord(caption.toUpperCase(), num(s.caption.fontSize), { scale: CAPTION_MAX_SCALE, caps: true, letterSpacing: num(s.caption.letterSpacing) });
            expect(w, caption).toBeLessThan(room);
        }
        expect(s.caption.flex).toBe(1);
    });

    it("the owners' words: no line limit, wrapping at word breaks; 280 characters of one unbroken word break inside the card (never sideways)", () => {
        const src = read('components/home/CommunityWelcomeCard.tsx');
        const block = src.slice(src.indexOf('testID="home-welcome-community-words"') - 200, src.indexOf('testID="home-welcome-community-words"'));
        expect(block).not.toContain('numberOfLines');
        // A word longer than the card has no break: Android and iOS break it inside the line (no ellipsis, no clipping), so
        // the text's box is never set to a fixed width or "nowrap" here.
        for (const k of ['width', 'flexShrink', 'flexWrap', 'whiteSpace']) expect(cw.words[k], k).toBeUndefined();
        const longest = 'x'.repeat(COMMUNITY_WELCOME_MAX_CHARS);
        const perLine = Math.floor(CARD_INNER / (0.62 * num(cw.words.fontSize) * FONT_SCALE));
        expect(perLine).toBeGreaterThan(10);
        // 280 characters at about 20 a line: about 14 lines, each one card wide. Long, but whole, and the card grows to hold it.
        expect(Math.ceil(longest.length / perLine)).toBeLessThanOrEqual(30);
    });

    it("right-to-left words align by their own script, not the app's: textAlign auto and writingDirection auto", () => {
        expect(cw.words.textAlign).toBe('auto');
        expect(cw.words.writingDirection).toBe('auto');
    });

    it('the inviter\'s line and "Say hello ›" wrap to their own rows where they don\'t fit side by side; each link a 48 dp target', () => {
        expect(cw.row.flexWrap).toBe('wrap');
        expect(num(cw.link.minHeight)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
        for (const line of [t('{name} invited you.', { name: 'Asha' }), t("You're the first one here."), t('Say hello ›'), t('Invite someone ›')]) {
            expect(longestWord(line, num(cw.small.fontSize)), line).toBeLessThanOrEqual(CARD_INNER);
        }
        // The owner's prompt is a whole row of its own (HomeRow, 48 dp), wrapping to three lines.
        expect(longestWord(words(COMMUNITY_WELCOME_CARD_WORDS.write), num(s.rowLine.fontSize))).toBeLessThanOrEqual(CARD_INNER);
        expect(longestWord(t("{community}'s welcome ›", { community: 'Riverside' }), num(s.rowLine.fontSize))).toBeLessThanOrEqual(CARD_INNER);
    });

    it('its words read at 4.5:1 or more on the card and its × on the clay band, in light and dark (central tokens only)', () => {
        for (const c of [lightColors, darkColors]) {
            expect(contrastRatio(c.text.heading, c.surface.card)).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(c.text.body, c.surface.card)).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(c.text.link, c.surface.card)).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(c.text.secondary, c.surface.card)).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(c.card.clay.ink, c.card.clay.tint)).toBeGreaterThanOrEqual(4.5);
        }
        const src = read('components/home/CommunityWelcomeCard.tsx');
        expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    });
});

// First steps as a tick list (S5, §4.1 item 4): the ring beside the count, a round tick and the line's words in the row.
describe('First steps as a tick list at 320dp × 1.3 (S5)', () => {
    it('"5 of 5 done" fits beside the 40 dp ring; each line keeps its longest word beside its tick and chevron', () => {
        const bodies = read('components/home/HomeCardBodies.tsx');
        const steps = bodies.slice(bodies.indexOf('export function StepsBody('), bodies.indexOf('\n}\n', bodies.indexOf('export function StepsBody(')));
        expect(steps).toContain('<ProgressRing');
        expect(steps).toContain("onPress={l.done ? undefined : () => onStep(l.id)}");
        const ring = 40 + 12;
        expect(longestWord(t('{n} of {m} done', { n: 5, m: 5 }), 18)).toBeLessThanOrEqual(CARD_INNER - ring);
        const tick = 24 + 10;
        for (const line of [t('Keep your 12 words safe'), t('Hear when someone answers you'), t('Post your first Offer')]) {
            expect(longestWord(line, num(s.rowLine.fontSize)), line).toBeLessThanOrEqual(CARD_INNER - tick - HOME_TARGET_DP);
        }
    });
});

// Home's once card (slice N1h; DESIGN-notify-and-backup-asks-fable-amend2.md §7, mockup state 5): the join's ask once, for a
// member already in, in Home's own card frame with a sky band, above the cards. The model is this file's (glyph widths at
// 1.3x); the drawn card, every language and every colour set are utils/__tests__/notify-once-card-render.test.ts.
describe("Home's once card at 320dp × 1.3 (N1h)", () => {
    const n = notifyAskCardStyles as unknown as Record<string, Record<string, unknown>>;
    const w = notifyOnceWords({ global: false, community: 'Upper Riverside Valley Neighbours' });

    it('its band\'s word fits in capitals at the caption\'s cap, with no "…" or × beside it (its two answers are its ways off)', () => {
        const caption = longestWord(w.band.toUpperCase(), num(s.caption.fontSize), { scale: CAPTION_MAX_SCALE, caps: true, letterSpacing: num(s.caption.letterSpacing) });
        expect(caption).toBeLessThan(CARD_INNER);
        const src = read('components/home/NotifyAskCard.tsx');
        expect(src).toContain('<HomeCard id="notify-once"');
        expect(src).not.toMatch(/onMenu=|onHold=|✕/);
    });

    it('every line keeps its longest word in the card, a long community name wraps under the title, and nothing is cut', () => {
        for (const [text, size] of [
            [w.title, n.title.fontSize], [`${w.never} ${w.only}`, n.body.fontSize], [`${w.arrives} ${w.ads}`, n.arrives.fontSize], [w.confirm, n.confirm.fontSize],
        ] as Array<[string, number]>) expect(longestWord(text, size), text).toBeLessThanOrEqual(CARD_INNER);
        expect(read('components/home/NotifyAskCard.tsx')).not.toMatch(/numberOfLines/);
    });

    it('Turn on notifications and Later are each a whole row and a 48 dp target; their words wrap inside, never shrink', () => {
        expect(num(n.turnOn.minHeight)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
        expect(num(n.later.minHeight)).toBeGreaterThanOrEqual(HOME_TARGET_DP);
        expect(longestWord(w.turnOn, num(n.turnOnText.fontSize))).toBeLessThanOrEqual(CARD_INNER - 2 * num(n.turnOn.paddingHorizontal));
        expect(longestWord(w.later, num(n.laterText.fontSize))).toBeLessThanOrEqual(CARD_INNER - 2 * num(n.later.paddingHorizontal));
        // The floating "+ ADD POST" steps aside for both.
        expect(read('components/home/NotifyAskCard.tsx')).toMatch(/<FabAware id="notify-once:buttons">/);
    });

    it('its words read at 4.5:1 or more on the card, its band\'s on the sky tint and Turn on\'s on the call to action, in light and dark', () => {
        for (const c of [lightColors, darkColors]) {
            for (const ink of [c.text.heading, c.text.body, c.text.secondary]) expect(contrastRatio(ink, c.surface.card)).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(c.card.sky.ink, c.card.sky.tint)).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(c.text.onBrand, c.action.cta)).toBeGreaterThanOrEqual(4.5);
        }
    });

    // Review of #3343: "never in Arrange" took the card from above the list as the bar went in, and every card jumped up by its
    // height. In Arrange it now stays where it is, quiet, and the way-back card stays held there too (the render suite's table
    // "Arrange keeps the member's place" measures the places).
    it('Home draws it at the top, above the cards (their places stay as Arrange measures them); in Arrange it stays there, quiet, and the way-back card waits there too', () => {
        const home = read('app/(tabs)/index.tsx');
        const at = home.indexOf('<NotifyAskCard');
        expect(at).toBeGreaterThan(-1);
        expect(at).toBeLessThan(home.indexOf('<Animated.View onLayout={e => { listY.current'));
        expect(home.slice(at - 200, at)).toContain('onceMayNow && once?.up && answer && (');
        expect(home.slice(at, home.indexOf('/>', at))).toContain('quiet={arrangeOn}');
        expect(home).toContain('const wayBackHeld = !once || once.held;');
        const safety = home.slice(home.indexOf("case 'safety':"), home.indexOf('<OneWayBackCard'));
        expect(safety).toContain('if (wayBackHeld) return null;');
    });
});


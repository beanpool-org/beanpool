import React, { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import { View, Text, Pressable, StyleSheet, type GestureResponderEvent, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { ARRANGE_WORDS, t, type CardHue } from '@beanpool/core';
import type { AppColors } from '../../constants/colors';
import { QUIET_OPACITY, quietWrapperProps } from './quiet';
import { ARRANGE_HOLD_MS } from '../../utils/arrange-drag';

/**
 * The pieces every Home card is made of (design §9 card anatomy, §10 accessibility): a caption that is a heading, an
 * optional "…" for the card's menu, lines that are each one full-width target at least 48dp tall with their whole text
 * in the screen reader's label, and a trailing link. A card grows in height only; nothing scrolls sideways.
 */

/** Captions keep to the app's own text cap at most (§9: 11 pt caps, `maxFontSizeMultiplier` 1.2, as the tab labels). */
export const CAPTION_MAX_SCALE = 1.2;
/** The shortest a line or button may be (§8 "48 dp minimum"). */
export const HOME_TARGET_DP = 48;
/** A listing's or a Pulse item's thumbnail (§9). */
export const HOME_THUMB_DP = 48;
/** The screen's side gutter and a card's own padding, for the layout checks at 320dp. */
export const HOME_GUTTER_DP = 16;
export const HOME_CARD_PADDING_DP = 14;

/** A path from the node ("/api/…") made an address on it; a full address as it is. */
export function onNode(nodeUrl: string | null, path: string | null | undefined): string | null {
    if (!path) return null;
    if (/^https?:\/\//i.test(path)) return path;
    if (!nodeUrl || !path.startsWith('/')) return null;
    return `${nodeUrl.replace(/\/+$/, '')}${path}`;
}

// ── The floating button's band (utils/fab-band.ts) ─────────────────────────────────────────────────────────────────

/** Where Home's cards report their actions (window coordinates, dp), so "+ ADD POST" steps aside while it would cover one. */
export interface FabBand {
    report: (key: string, at: { top: number; bottom: number } | null) => void;
    /** Changes when the list's content moved under the actions (a card came or went): every action measures again. */
    version: number;
}
export const FabBandContext = createContext<FabBand | null>(null);

/**
 * A card's buttons, chips or trailing link: measured on screen as it lays out (and again shortly after, as the list
 * settles, and whenever the list's content changed), and reported to Home's floating button. Not flattened away
 * (Android), so it can be measured.
 */
export function FabAware({ id, children, style }: { id: string; children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
    const band = useContext(FabBandContext);
    const ref = useRef<View>(null);
    const bandRef = useRef(band);
    bandRef.current = band;
    const measure = useCallback(() => {
        ref.current?.measureInWindow?.((_x, y, _w, h) => {
            if (h > 0) bandRef.current?.report(id, { top: y, bottom: y + h });
        });
    }, [id]);
    const version = band?.version ?? 0;
    useEffect(() => {
        measure();
        const t = setTimeout(measure, 300);
        return () => clearTimeout(t);
    }, [version, measure]);
    useEffect(() => () => { bandRef.current?.report(id, null); }, [id]);
    return <View ref={ref} collapsable={false} onLayout={measure} style={style}>{children}</View>;
}

// ── The card ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** A card in Arrange (DESIGN-home-layout-fable.md §3.2): its band's arrows, or "Stays here" on the fixed two and a pin. */
export interface ArrangeBand {
    /** The card's screen-reader name, for the arrows' labels. */
    label: string;
    /** It can't move: the band says so instead of offering arrows. */
    stays?: boolean;
    canUp?: boolean;
    canDown?: boolean;
    onMove?: (direction: 'up' | 'down') => void;
    /** The arrows themselves, so focus stays on one after a move, or moves to its twin at an end. */
    upRef?: React.RefObject<View | null>;
    downRef?: React.RefObject<View | null>;
}

/** Holding a band this long enters Arrange. */
export const HOLD_MS = 500;

/** A hold's handler: the press as it fired, for where the finger is (the drag, DESIGN-home-arrange-in-place-fable.md §2.2). */
export type OnHold = (e: GestureResponderEvent) => void;

/**
 * In Arrange, the whole of a card that moves is its handle (§2.2): this lies under the card's band and over its quiet
 * inside, which no touch reaches, so a finger held still on the inside for ARRANGE_HOLD_MS lifts the card. A finger that
 * moves first is scrolling: the Pressable lets the list take the touch and nothing is lifted. Nothing for TalkBack or a
 * keyboard to land on (the arrows are their way). TalkBack can still pass a long press through to it (measured on the
 * emulator: its explore hold and its double tap and hold both reached the hold), so the drag refuses to lift while a
 * screen reader is on (useArrangeDrag.ts `lift`).
 */
export function HoldSurface({ id, onLift }: { id: string; onLift: OnHold }) {
    return (
        <Pressable
            onLongPress={onLift}
            delayLongPress={ARRANGE_HOLD_MS}
            accessible={false}
            focusable={false}
            importantForAccessibility="no"
            style={StyleSheet.absoluteFill}
            testID={`home-hold-${id}`}
        />
    );
}

/**
 * A card's ↑ ↓ in Arrange, or "Stays here" on the fixed two and a pinned Find: the same two 48dp targets "Tune" and the "…"
 * take outside it, so a band keeps its height. One place, for every card with a band (and the one that gets a band only here).
 */
export function ArrangeControls({ id, ink, colors, arrange }: { id: string; ink: string; colors: AppColors; arrange: ArrangeBand }) {
    const s = homeStyles(colors);
    const arrow = (dir: 'up' | 'down', on: boolean, ref: React.RefObject<View | null> | undefined, a11y: string) => (
        <Pressable
            ref={ref}
            disabled={!on}
            onPress={() => arrange.onMove?.(dir)}
            style={({ pressed }) => [s.menuButton, dir === 'up' && s.arrowFirst, pressed && s.pressed]}
            accessibilityRole="button"
            accessibilityLabel={a11y}
            accessibilityState={{ disabled: !on }}
            testID={`home-arrange-${id}-${dir}`}
        >
            <MaterialCommunityIcons name={dir === 'up' ? 'arrow-up' : 'arrow-down'} size={22} color={ink} style={on ? undefined : s.arrowOff} />
        </Pressable>
    );
    return (
        <View style={s.captionTargets}>
            {arrange.stays ? (
                <Text style={[s.stays, { color: ink }]} maxFontSizeMultiplier={CAPTION_MAX_SCALE} testID={`home-arrange-${id}-stays`}>{t(ARRANGE_WORDS.stays)}</Text>
            ) : (
                <>
                    {arrow('up', !!arrange.canUp, arrange.upRef, t('Move {card} up', { card: arrange.label }))}
                    {arrow('down', !!arrange.canDown, arrange.downRef, t('Move {card} down', { card: arrange.label }))}
                </>
            )}
        </View>
    );
}

/**
 * A band for a card that has none on Home (the "one way back" card draws its own frame): the caption and the arrows, across
 * the top of that frame, as every other card's band has them in Arrange.
 */
export function ArrangeBandRow({ id, caption, hue, colors, arrange, style, onLift, onLayout }: {
    id: string;
    caption: string;
    hue: CardHue;
    colors: AppColors;
    arrange: ArrangeBand;
    style?: StyleProp<ViewStyle>;
    /** The card can be dragged: a hold on the band lifts it, and a hold on the quiet inside under it (HoldSurface, drawn first). */
    onLift?: OnHold;
    /** The band's own measure: a card that has no band on Home grows by it in Arrange, and Home keeps the member's place. */
    onLayout?: (e: LayoutChangeEvent) => void;
}) {
    const s = homeStyles(colors);
    const { tint, ink } = colors.card[hue];
    return (
        <>
            {onLift ? <HoldSurface id={id} onLift={onLift} /> : null}
            <Pressable onLongPress={onLift} delayLongPress={ARRANGE_HOLD_MS} accessible={false} focusable={false} style={[s.captionRow, { backgroundColor: tint }, style]} onLayout={onLayout} testID={`card-band-${id}`}>
                <Text style={[s.caption, { color: ink }]} accessibilityRole="header" accessibilityLabel={caption} maxFontSizeMultiplier={CAPTION_MAX_SCALE} numberOfLines={2}>
                    {caption}
                </Text>
                <ArrangeControls id={id} ink={ink} colors={colors} arrange={arrange} />
            </Pressable>
        </>
    );
}

export function HomeCard({ id, caption, menuLabel, colors, onMenu, menuRef, right, children, testID, accent, hue, onHold, arrange, quiet, onLift }: {
    /** For the floating button's band: the caption's own targets (the "…", "Tune") report where they rest. */
    id: string;
    caption: string;
    /** The card as its "…" says it (utils/home-cards.ts cardLabelName: a saved search by its words); the caption if absent. */
    menuLabel?: string;
    colors: AppColors;
    /** The card's "…" (Settings…, Arrange, Remove); absent on the cards that can't be removed. */
    onMenu?: () => void;
    /** The "…" itself, so focus returns to it when the menu closes (§10). */
    menuRef?: React.RefObject<View | null>;
    /** Drawn before the "…" on the caption's line (the Market card's "Tune"). */
    right?: React.ReactNode;
    children: React.ReactNode;
    testID?: string;
    /** The Needs you card: a warm edge (never red), with the words saying the same (§6.3). */
    accent?: boolean;
    /** The card's hue from brand-colours (S1). */
    hue?: CardHue;
    /**
     * Holding the band enters Arrange; absent where it doesn't (a visitor's Home, Getting started). The press goes with it:
     * a finger still down carries the card on as a drag (§2.2).
     */
    onHold?: OnHold;
    /** In Arrange: the band's arrows (or "Stays here") stand in for "Tune" and the "…"; `children` is the card as Home draws it. */
    arrange?: ArrangeBand;
    /** In Arrange: the card's inside is dimmed and quiet, so a tap on it does nothing until Done. */
    quiet?: boolean;
    /** In Arrange, on a card that moves: a hold anywhere on it but its arrows lifts it (ARRANGE_HOLD_MS). */
    onLift?: OnHold;
}) {
    const s = homeStyles(colors);
    const cardHue: CardHue = hue ?? (accent ? 'amber' : 'sage');
    const { tint, ink } = colors.card[cardHue];
    return (
        <View style={[s.card, accent && s.cardAccent]} testID={testID}>
            {/* First, so the band (and its arrows) lie over it; the quiet inside lets every touch through to it. */}
            {arrange && onLift ? <HoldSurface id={id} onLift={onLift} /> : null}
            <Pressable
                onLongPress={arrange ? onLift : onHold}
                delayLongPress={arrange ? ARRANGE_HOLD_MS : HOLD_MS}
                // No target of its own for TalkBack or a keyboard: the caption stays a heading, and "…" → Arrange is their way in.
                accessible={false}
                focusable={false}
                style={[s.captionRow, { backgroundColor: tint }]}
                testID={`card-band-${id}`}
            >
                {/* Drawn in capitals; read in its own words (a screen reader can spell an all-caps word out). */}
                <Text style={[s.caption, { color: ink }]} accessibilityRole="header" accessibilityLabel={caption} maxFontSizeMultiplier={CAPTION_MAX_SCALE} numberOfLines={2}>
                    {caption}
                </Text>
                {arrange ? (
                    <ArrangeControls id={id} ink={ink} colors={colors} arrange={arrange} />
                ) : (right || onMenu) && (
                    // The "…" sits at the card's right edge, where "+ ADD POST" floats: it steps aside for it too.
                    <FabAware id={`${id}:caption`} style={s.captionTargets}>
                        {/* A quiet card with no arrows (the Beans example) keeps what its band carries, but untouchable. */}
                        {right ? <View {...quietWrapperProps(quiet)} style={quiet ? s.quietBand : s.band}>{right}</View> : null}
                        {onMenu && (
                            <Pressable
                                ref={menuRef}
                                onPress={onMenu}
                                style={({ pressed }) => [s.menuButton, pressed && s.pressed]}
                                accessibilityRole="button"
                                accessibilityLabel={t('Card options for {card}', { card: menuLabel ?? caption })}
                                testID={testID ? `${testID}-menu` : undefined}
                            >
                                <MaterialCommunityIcons name="dots-horizontal" size={22} color={ink} />
                            </Pressable>
                        )}
                    </FabAware>
                )}
            </Pressable>
            {/* One wrapper in both states (quiet.ts): Arrange dims and silences it, but never changes what the card's inside is. */}
            <View {...quietWrapperProps(quiet)} style={quiet ? s.quiet : undefined} testID={quiet ? `home-quiet-${id}` : undefined}>{children}</View>
        </View>
    );
}

/** One line of a card: one target, the whole width, its whole text for the screen reader (§10 "One target per line"). */
export function HomeRow({ text, sub, subWhole = false, subBadge, a11y, onPress, left, right, colors, lines = 2, strong, testID }: {
    text: string;
    sub?: string | null;
    /** The second line says a price, so it is never cut: it takes the lines it needs (money words §2.2). Any other is two lines at most. */
    subWhole?: boolean;
    /** Drawn at the start of the second line (a listing's OFFER/NEED), so the first line keeps the row's width. */
    subBadge?: React.ReactNode;
    a11y: string;
    onPress?: () => void;
    left?: React.ReactNode;
    right?: React.ReactNode;
    colors: AppColors;
    lines?: number;
    strong?: boolean;
    testID?: string;
}) {
    const s = homeStyles(colors);
    const body = (
        <>
            {left}
            <View style={s.rowText}>
                <Text style={[s.rowLine, strong && s.rowStrong]} numberOfLines={lines}>{text}</Text>
                {subBadge ? (
                    <View style={s.subRow}>
                        {subBadge}
                        {!!sub && <Text style={[s.rowSub, s.subBeside]} numberOfLines={subWhole ? undefined : 2}>{sub}</Text>}
                    </View>
                ) : !!sub && <Text style={s.rowSub} numberOfLines={subWhole ? undefined : 2}>{sub}</Text>}
            </View>
            {right}
        </>
    );
    if (!onPress) {
        return <View style={s.row} accessible accessibilityLabel={a11y} testID={testID}>{body}</View>;
    }
    return (
        <Pressable
            onPress={onPress}
            style={({ pressed }) => [s.row, pressed && s.pressed]}
            accessibilityRole="button"
            accessibilityLabel={a11y}
            testID={testID}
        >
            {body}
        </Pressable>
    );
}

/** The trailing link ("See all ›", "All events ›", "Arrange ›"): the whole width is the target, the words at the end. */
export function HomeLink({ id, text, a11y, onPress, colors, testID, linkRef }: {
    id: string;
    text: string;
    a11y: string;
    onPress: () => void;
    colors: AppColors;
    testID?: string;
    /** The link itself, for what gives focus back to it. */
    linkRef?: React.RefObject<View | null>;
}) {
    const s = homeStyles(colors);
    return (
        <FabAware id={id}>
            <Pressable ref={linkRef} onPress={onPress} style={({ pressed }) => [s.link, pressed && s.pressed]} accessibilityRole="link" accessibilityLabel={a11y} testID={testID}>
                <Text style={s.linkText} numberOfLines={1}>{text} ›</Text>
            </Pressable>
        </FabAware>
    );
}

/** The community card's two links (CARD-FRAME §1.1): one row where they fit, each wrapping whole to its own row where they don't. */
export const communityLinksStyle = { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', columnGap: 20 } as const;

/** A card's button: wraps to a second row rather than shrinking its words (§9 "buttons flexShrink: 0"). */
export function HomeButton({ text, a11y, onPress, colors, primary, busy, testID }: {
    text: string;
    a11y?: string;
    onPress: () => void;
    colors: AppColors;
    primary?: boolean;
    /** Its work is under way: the press does nothing, and a screen reader hears it is busy and disabled. */
    busy?: boolean;
    testID?: string;
}) {
    const s = homeStyles(colors);
    return (
        <Pressable
            onPress={onPress}
            disabled={busy}
            style={({ pressed }) => [s.button, primary && s.buttonPrimary, pressed && (primary ? s.buttonPrimaryPressed : s.pressed)]}
            accessibilityRole="button"
            accessibilityLabel={a11y ?? text}
            accessibilityState={busy ? { disabled: true, busy: true } : undefined}
            testID={testID}
        >
            <Text style={[s.buttonText, primary && s.buttonTextPrimary]}>{text}</Text>
        </Pressable>
    );
}

const cache = new WeakMap<AppColors, ReturnType<typeof make>>();
export function homeStyles(colors: AppColors) {
    let s = cache.get(colors);
    if (!s) {
        s = make(colors);
        cache.set(colors, s);
    }
    return s;
}

function make(colors: AppColors) {
    return StyleSheet.create({
        card: {
            marginHorizontal: HOME_GUTTER_DP, marginBottom: 10, borderRadius: 14, borderWidth: 1, borderColor: colors.border.default,
            backgroundColor: colors.surface.card, paddingHorizontal: HOME_CARD_PADDING_DP, paddingTop: 4, paddingBottom: 6,
        },
        cardAccent: { borderColor: colors.card.amber.ink },
        captionRow: {
            flexDirection: 'row', alignItems: 'center', minHeight: HOME_TARGET_DP,
            marginHorizontal: -HOME_CARD_PADDING_DP, marginTop: -4, marginBottom: 4,
            paddingHorizontal: HOME_CARD_PADDING_DP, borderTopLeftRadius: 13, borderTopRightRadius: 13,
        },
        caption: {
            flex: 1, fontSize: 11, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase', color: colors.text.secondary,
        },
        captionTargets: { flexDirection: 'row', alignItems: 'center', flexShrink: 0 },
        menuButton: { width: HOME_TARGET_DP, height: HOME_TARGET_DP, marginRight: -12, alignItems: 'center', justifyContent: 'center', borderRadius: HOME_TARGET_DP / 2, flexShrink: 0 },
        // In Arrange a card's inside is dimmed (QUIET_OPACITY), and its taps and its words go quiet until Done.
        quiet: { opacity: QUIET_OPACITY },
        // What the band's own extra ("+ Add", a pill) sits in, on Home and in Arrange: a row, so it lies in the band as it did bare.
        band: { flexDirection: 'row', alignItems: 'center' },
        quietBand: { flexDirection: 'row', alignItems: 'center' },
        // Only the last arrow reaches into the card's edge, as the "…" does.
        arrowFirst: { marginRight: 0 },
        arrowOff: { opacity: 0.4 },
        stays: { fontSize: 12, fontWeight: '800', flexShrink: 0 },
        pressed: { backgroundColor: colors.surface.subtle },
        row: { flexDirection: 'row', alignItems: 'center', minHeight: HOME_TARGET_DP, paddingVertical: 6, gap: 10 },
        rowText: { flex: 1, minWidth: 0 },
        rowLine: { fontSize: 15, lineHeight: 20, color: colors.text.body },
        rowStrong: { fontWeight: '700', color: colors.text.heading },
        rowSub: { fontSize: 13, lineHeight: 18, color: colors.text.secondary, marginTop: 1 },
        // A price with no room beside the OFFER / NEED chip takes the line under it (money words §2.2).
        subRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6, rowGap: 2, marginTop: 2 },
        subBeside: { flexShrink: 1, marginTop: 0 },
        link: { minHeight: HOME_TARGET_DP, alignItems: 'flex-end', justifyContent: 'center' },
        linkText: { fontSize: 14, fontWeight: '700', color: colors.text.link },
        buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6, marginBottom: 4 },
        button: {
            minHeight: HOME_TARGET_DP, flexShrink: 0, maxWidth: '100%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12,
            borderWidth: 1, borderColor: colors.border.strong, backgroundColor: colors.surface.card, alignItems: 'center', justifyContent: 'center',
        },
        buttonPrimary: { backgroundColor: colors.brand.fill, borderColor: colors.brand.primary },
        // Pressed, the primary button goes a deeper green: surface.subtle under its white words was 1.15:1 in light.
        buttonPrimaryPressed: { backgroundColor: colors.brand.fillPressed },
        buttonText: { fontSize: 14, fontWeight: '700', color: colors.text.body, textAlign: 'center' },
        buttonTextPrimary: { color: colors.text.inverse },
        thumb: { width: HOME_THUMB_DP, height: HOME_THUMB_DP, borderRadius: 10, backgroundColor: colors.surface.subtle, flexShrink: 0 },
        thumbEmpty: { alignItems: 'center', justifyContent: 'center' },
        badge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, flexShrink: 0, alignSelf: 'flex-start' },
        badgeText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
        trailing: { fontSize: 13, fontWeight: '700', color: colors.text.secondary, flexShrink: 0 },
        chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2, marginBottom: 8 },
        chip: {
            minHeight: HOME_TARGET_DP, flexShrink: 0, maxWidth: '100%', paddingHorizontal: 12, borderRadius: 24, borderWidth: 1,
            borderColor: colors.border.strong, backgroundColor: colors.surface.card, alignItems: 'center', justifyContent: 'center',
        },
        chipOn: { backgroundColor: colors.accent.fill, borderColor: colors.accent.primary },
        chipText: { fontSize: 14, fontWeight: '700', color: colors.text.body },
        chipTextOn: { color: colors.text.onAccent },
        chipMore: { flexDirection: 'row', columnGap: 4, borderStyle: 'dashed' },
        // What are you into? on a small screen or with big text: tiles, three across, the picture over the word, so eight
        // chips and More are three rows.
        tiles: { gap: 6 },
        tile: { width: '31%', paddingHorizontal: 2, paddingVertical: 2, borderRadius: 12 },
        tileText: { fontSize: 12, textAlign: 'center', alignSelf: 'stretch' },
        note: { fontSize: 13, lineHeight: 18, color: colors.text.secondary, marginBottom: 6 },
        faces: { flexDirection: 'row', marginRight: 2, flexShrink: 0 },
    });
}

/**
 * What the pseudo-locale render tests of words sweep B11 share (profiles, events, finding and starting a community, the
 * app shell and the rest): React Native's host components as plain tags carrying what a member reads (text, screen-reader
 * labels and hints, placeholders, alerts) and the layout props the 320 dp checks read, and the checks themselves. Used by
 * profile-words-render.test.ts, events-words-render.test.ts, find-start-words-render.test.ts, shell-words-render.test.ts
 * and rest-words-render.test.ts. Not a test file itself.
 *
 * In the pseudo-locale (`xx`: every sentence accented, padded ~35 % and bracketed) any of those with letters outside a
 * bracket bypassed t(). What members, communities and servers wrote (names, a bio, an event's title, a node's own words)
 * is named by each test and taken out first.
 */
import { createElement, Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/**
 * What the platform does with a Modal, for the tests that need iOS (the iOS Market freeze, 9 Nov, and its round 2). By default a
 * Modal draws while `visible` and reports `onShow`, as Android's Dialog and the web do. A test sets these and calls `reset()` after:
 *  - `refuse`: iOS refusing every Modal asked for (the screen under it was still being presented): nothing is drawn and
 *    `onShow` never fires.
 *  - `ios`: Platform.OS is 'ios', and a Modal that closes (`visible` goes false) stays closing until `finishClosing()`, as UIKit's
 *    dismissal takes its fade. A Modal asked for while any other is closing is refused for good: React Native has marked it
 *    presented and never asks UIKit again (RCTModalHostViewComponentView), so it stays dark until its `visible` goes false and
 *    true again. `finishClosing()` is the dismissals ending: each closed Modal's `onDismiss` fires, as iOS's does.
 */
export const modalControl = {
    refuse: false,
    ios: false,
    closing: new Map<symbol, () => void>(),
    finishClosing() {
        const done = [...this.closing.values()];
        this.closing.clear();
        for (const d of done) d();
    },
    reset() { this.refuse = false; this.ios = false; this.closing.clear(); },
};

/**
 * Platform.OS: 'android' as the render tests have always run, 'ios' while `modalControl.ios` is set, and whatever a test assigns
 * to it (map-light-dark-render.test.ts sets it itself). `select` stays as it was: Android's value, unless `modalControl.ios`.
 */
export function platformStandIn(version?: number) {
    let assigned: string | undefined;
    const os = () => assigned ?? (modalControl.ios ? 'ios' : 'android');
    return {
        get OS() { return os(); },
        set OS(v: string) { assigned = v; },
        ...(version === undefined ? {} : { Version: version }),
        select: (o: Record<string, unknown>) => (modalControl.ios ? o.ios : o.android) ?? o.default,
    };
}

/** React Native's Modal as `modalControl` has it (see above). Shared by the render tests that draw their own react-native mock. */
export function modalStandIn({ visible, children, onShow, onDismiss }: { visible: boolean; children?: unknown; onShow?: () => void; onDismiss?: () => void }) {
    const id = useRef(Symbol('modal')).current;
    const [refused, setRefused] = useState(false);
    const up = useRef(false);
    const dismissed = useRef(onDismiss);
    dismissed.current = onDismiss;
    // Closing is noted in the commit that hides it, before any Modal asked for in that same commit decides (effects run after).
    useLayoutEffect(() => {
        if (!visible && up.current) {
            up.current = false;
            if (modalControl.ios) modalControl.closing.set(id, () => dismissed.current?.());
        }
    }, [visible]);
    useEffect(() => {
        if (!visible) { setRefused(false); return; }
        if (modalControl.refuse || (modalControl.ios && modalControl.closing.size > 0)) { setRefused(true); return; }
        up.current = true;
        onShow?.();
    }, [visible]);
    return visible && !refused && !modalControl.refuse ? createElement('div', { 'data-modal': 'true' }, children as any) : null;
}

/** What the screen said in alerts: titles, bodies and buttons in order; `buttons` the last alert's, to press one. */
export interface Said { said: string[]; buttons: Array<{ text?: string; onPress?: () => unknown }> }

const roles: Record<string, string> = { header: 'heading', button: 'button', link: 'link', checkbox: 'checkbox', alert: 'alert', switch: 'switch', radio: 'radio', imagebutton: 'button', list: 'list' };
const flat = (style: unknown): Record<string, any> => Object.assign({}, ...[style].flat(8).filter((x) => x && typeof x === 'object'));

/** The props that take a view out of a screen reader's reach (VoiceOver's two, TalkBack's one), as the drawn tree keeps them. */
export function a11yAttrs(props: Record<string, any>): Record<string, string> {
    return {
        ...(props.accessibilityViewIsModal ? { 'data-ios-modal': 'true' } : {}),
        ...(props.accessibilityElementsHidden ? { 'data-ios-hidden': 'true' } : {}),
        ...(props.importantForAccessibility === 'no-hide-descendants' ? { 'data-android-hidden': 'true' } : {}),
    };
}

/**
 * react-native, as plain tags. `said` collects every Alert's words. `styles` also writes each host's style on it as `data-style`,
 * which yoga-dom-layout.ts lays out.
 */
export function nativeMock(said: Said, { styles = false }: { styles?: boolean } = {}) {
    const el = (tag: string) => function Host(props: Record<string, any>) {
        const { children, onPress, onValueChange, accessibilityLabel, accessibilityHint, accessibilityRole, testID, placeholder, numberOfLines, adjustsFontSizeToFit, minimumFontScale, onLayout, value, onChangeText, disabled } = props;
        useEffect(() => { onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 280, height: 40 } } }); }, []);
        const attrs: Record<string, unknown> = {};
        if (testID) attrs['data-testid'] = testID;
        if (onPress && !disabled) attrs.onClick = (e: { stopPropagation(): void }) => { e.stopPropagation(); onPress({ stopPropagation() {}, nativeEvent: {} }); };
        if (onValueChange && !disabled) attrs.onClick = () => onValueChange(!value);
        if (onChangeText) { attrs.onChange = (e: { target: { value: string } }) => onChangeText(e.target.value); attrs.value = value ?? ''; }
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (accessibilityHint) attrs['data-hint'] = accessibilityHint;
        if (accessibilityRole && roles[accessibilityRole]) attrs.role = roles[accessibilityRole];
        if (placeholder) attrs.placeholder = placeholder;
        if (numberOfLines) attrs['data-lines'] = String(numberOfLines);
        if (adjustsFontSizeToFit) attrs['data-shrinks'] = 'true';
        if (minimumFontScale !== undefined) attrs['data-min-scale'] = String(minimumFontScale);
        if (props.allowFontScaling === false) attrs['data-noscale'] = 'true';
        const s = flat(typeof props.style === 'function' ? props.style({ pressed: false }) : props.style);
        if (styles) attrs['data-style'] = JSON.stringify(s);
        if (styles && props.maxFontSizeMultiplier) attrs['data-max-scale'] = String(props.maxFontSizeMultiplier);
        if (s.flexDirection === 'row') attrs['data-row'] = 'true';
        if (s.flexWrap === 'wrap') attrs['data-wrap'] = 'true';
        if (s.flex !== undefined) attrs['data-flex'] = String(s.flex);
        if (typeof s.flexShrink === 'number' && s.flexShrink > 0) attrs['data-flex-shrink'] = String(s.flexShrink);
        if (typeof s.fontSize === 'number') attrs['data-font'] = String(s.fontSize);
        if (typeof s.width === 'number') attrs['data-width'] = String(s.width);
        if (s.textTransform) attrs['data-transform'] = s.textTransform;
        if (typeof s.borderColor === 'string') attrs['data-border-color'] = s.borderColor;
        Object.assign(attrs, a11yAttrs(props));
        return createElement(tag, attrs, typeof children === 'function' ? children({ pressed: false }) : children);
    };
    const listener = () => ({ remove() {} });
    const asNode = (c: unknown): ReactNode => (typeof c === 'function' ? createElement(c as any) : (c as ReactNode));
    const FlatList = ({ data, renderItem, keyExtractor, ListHeaderComponent, ListEmptyComponent, ListFooterComponent }: Record<string, any>) =>
        createElement('div', { 'data-list': 'true' },
            asNode(ListHeaderComponent),
            (data ?? []).length
                ? (data as unknown[]).map((item, index) => createElement(Fragment, { key: keyExtractor ? keyExtractor(item, index) : String(index) }, renderItem({ item, index })))
                : asNode(ListEmptyComponent),
            asNode(ListFooterComponent));
    class Value { constructor(public v: number) {} setValue(v: number) { this.v = v; } interpolate() { return 0; } }
    const anim = () => ({ start: (cb?: () => void) => cb?.(), stop: () => {} });
    return {
        Platform: platformStandIn(34),
        View: el('div'), Text: el('span'), Pressable: el('button'), TouchableOpacity: el('button'), ScrollView: el('div'), TextInput: el('input'),
        SafeAreaView: el('div'), Switch: el('button'), Image: Object.assign(el('img'), { getSize: (_uri: string, ok: (w: number, h: number) => void) => ok(600, 800) }), KeyboardAvoidingView: el('div'),
        ActivityIndicator: (props: { accessibilityLabel?: string }) => createElement('span', { 'data-spinner': 'true', ...(props.accessibilityLabel ? { 'aria-label': props.accessibilityLabel } : {}) }),
        RefreshControl: () => null,
        FlatList, SectionList: FlatList,
        // A Modal that is up reports `onShow`, as React Native's does; iOS's refusals and dismissals are `modalControl`'s (above).
        Modal: modalStandIn,
        // React Native's status-bar stack, which components/LightBarModal.tsx (the photo viewer) pushes on.
        StatusBar: { pushStackEntry: () => ({}), popStackEntry: () => {} },
        Animated: { View: el('div'), Text: el('span'), FlatList, Value, add: () => new Value(0), multiply: () => new Value(0), timing: anim, spring: anim, loop: anim, sequence: anim, parallel: anim, event: () => () => {}, createAnimatedComponent: (c: unknown) => c },
        Easing: { inOut: () => () => 0, ease: () => 0, linear: () => 0, out: () => () => 0 },
        StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {}, absoluteFillObject: {}, flatten: (s: unknown) => flat(s) },
        Alert: {
            alert: (title: string, body?: string, buttons?: Array<{ text?: string; onPress?: () => unknown }>) => {
                if (title) said.said.push(title);
                if (body) said.said.push(body);
                for (const b of buttons ?? []) if (b.text) said.said.push(b.text);
                said.buttons = buttons ?? [];
            },
        },
        Share: { share: async (content: { message?: string }) => { if (content.message) said.said.push(content.message); return {}; } },
        Linking: { openSettings: async () => {}, openURL: async () => {}, canOpenURL: async () => true },
        Keyboard: { addListener: listener, dismiss() {} },
        AppState: { addEventListener: listener, currentState: 'active' },
        BackHandler: { addEventListener: listener },
        DeviceEventEmitter: { addListener: listener, emit() {} },
        AccessibilityInfo: { isReduceMotionEnabled: async () => true, isScreenReaderEnabled: async () => false, announceForAccessibility: (s: string) => { said.said.push(s); }, addEventListener: listener },
        I18nManager: { isRTL: false, getConstants: () => ({ localeIdentifier: 'en_US' }), allowRTL: () => {}, forceRTL: () => {} },
        NativeModules: {},
        PixelRatio: { getFontScale: () => 1.3, get: () => 1.5 },
        Dimensions: { get: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }), addEventListener: listener },
        useWindowDimensions: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }),
        useColorScheme: () => 'light',
    };
}

/** Letters left once every bracket, and the words given (names, addresses, codes), are taken out. */
export function outsideBrackets(text: string | null | undefined, written: readonly string[] = []): string {
    if (!text) return '';
    let rest = text;
    for (let was = ''; was !== rest;) { was = rest; rest = rest.replace(/\[[^[\]]*\]/g, ''); }
    for (const w of [...written].sort((a, b) => b.length - a.length)) rest = rest.split(w).join('');
    return rest.replace(/[^\p{L}]+/gu, ' ').trim();
}

/** Everything a member reads in `host` (and in the alerts said) that has letters outside a bracket. */
export function bypassing(host: Element, written: readonly string[] = [], said: readonly string[] = []): string[] {
    const out = new Set<string>();
    const doc = host.ownerDocument;
    const walker = doc.createTreeWalker(host, 4 /* NodeFilter.SHOW_TEXT */);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        // An amount's word is drawn small beside its figure (CurrencyDisplay `small`): one translated phrase in two sizes,
        // so it is judged by the whole line it is part of.
        const holder = n.parentElement?.getAttribute('data-testid') === 'amount-word' ? n.parentElement.parentElement : n.parentElement;
        const whole = holder?.textContent ?? n.nodeValue;
        if (outsideBrackets(whole, written)) out.add(`text: ${JSON.stringify(whole)}`);
    }
    for (const [attr, kind] of [['aria-label', 'label'], ['data-hint', 'hint'], ['placeholder', 'placeholder']] as const) {
        for (const e of Array.from(host.querySelectorAll(`[${attr}]`))) {
            const v = e.getAttribute(attr);
            if (outsideBrackets(v, written)) out.add(`${kind}: ${JSON.stringify(v)}`);
        }
    }
    for (const line of said) if (outsideBrackets(line, written)) out.add(`alert: ${JSON.stringify(line)}`);
    return [...out];
}

/** How many spans read as one bracketed sentence: in English it is none. */
export const bracketed = (host: Element) => Array.from(host.querySelectorAll('span')).filter((s) => /^\[.*\]$/su.test(s.textContent ?? '')).length;

// ── 320 dp with text at 1.3× ────────────────────────────────────────────────────────────────────────────────────────

export const SCALE = 1.3;
const glyphEm = (c: string) => (/\p{M}/u.test(c) || /[\uFE0F\u200B\u200C\u200D]/.test(c) ? 0 : /\p{Extended_Pictographic}/u.test(c) ? 1.25 : 0.62);
export const widthOf = (text: string, px: number) => Array.from(text).reduce((w, c) => w + glyphEm(c) * px, 0);
export const widestWord = (text: string) => text.split(/[\s\u200B~]+/).reduce((a, b) => (widthOf(b, 1) > widthOf(a, 1) ? b : a), '');
export const fontOf = (el: Element): number => { for (let e: Element | null = el; e; e = e.parentElement) { const f = e.getAttribute('data-font'); if (f) return Number(f); } return 14; };
/** The scale a text is drawn at: 1 where it doesn't follow the phone's text size, else 1.3, times how far it may shrink. */
export const scaleOf = (el: Element): number => {
    let follows = true;
    for (let e: Element | null = el; e; e = e.parentElement) if (e.getAttribute('data-noscale') === 'true') { follows = false; break; }
    return (follows ? SCALE : 1) * Number(el.getAttribute('data-min-scale') ?? (el.getAttribute('data-shrinks') === 'true' ? 0.5 : 1));
};

/**
 * What doesn't fit `column` dp at 1.3×: a word wider than the column at the size it is drawn at (its smallest, where it
 * shrinks; `written`, a name or an address, is left out), and a translated text beside something in a row that neither
 * wraps, takes the room left (flex) nor gives way (flexShrink), when it is longer than a short tag.
 */
export function unfit(host: Element, column: number, written: readonly string[] = []): string[] {
    const out: string[] = [];
    for (const span of Array.from(host.querySelectorAll('span')).filter((s) => s.children.length === 0 && /\p{L}/u.test(s.textContent ?? ''))) {
        let text = span.textContent ?? '';
        for (const w of written) text = text.split(w).join(' ');
        const word = widestWord(text);
        const px = fontOf(span) * scaleOf(span);
        if (widthOf(word, px) > column) out.push(`${word} (${Math.round(widthOf(word, px))} > ${column})`);
        const row = span.parentElement;
        if (/^\[/.test(span.textContent ?? '') && row?.getAttribute('data-row') === 'true' && row.getAttribute('data-wrap') !== 'true'
            && row.children.length > 1 && !span.getAttribute('data-flex') && !span.getAttribute('data-flex-shrink') && span.getAttribute('data-shrinks') !== 'true'
            && widthOf(span.textContent ?? '', px) > column * 0.4) out.push(`stuck in a row: ${span.textContent}`);
    }
    return out;
}

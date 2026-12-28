// @vitest-environment jsdom
/**
 * New Event's button with something missing (the web's goes to the first missing field since #3571; the phone's was off
 * without a photo). It is pressed: it scrolls to the first missing field in the form's order and says its words. It is off
 * only while sending. The form drawn for real, as event-pin-approximate-render.test.ts draws it; each field's place in the
 * scroll is what the test lays out.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const seen = vi.hoisted(() => ({
    scrolls: [] as number[], alerts: [] as Array<{ words?: string; ok?: () => void }>, focused: [] as string[],
    type: new Map<string, (v: string) => void>(), picked: null as null | ((e: any, d?: Date) => void),
    mapPress: null as null | ((e: any) => void), pickerOpens: 0, views: 0,
}));
vi.mock('../../components/useKeepCaretVisible', () => ({
    useKeepCaretVisible: () => ({ scrollRef: { current: { scrollTo: (o: { y: number }) => seen.scrolls.push(o.y) } }, scrollProps: {}, reveal: () => {} }),
}));
vi.mock('react-native', async () => {
    const React = await import('react');
    const el = (tag: string) => (props: Record<string, any>) => {
        const { children, onPress, accessibilityLabel, accessibilityRole, disabled, onLayout } = props;
        // Each block that reports where it starts is laid out in the order it mounts, 1000 apart.
        const y = React.useRef(0);
        React.useLayoutEffect(() => {
            if (!onLayout) return;
            y.current = ++seen.views * 1000;
            node.current?.setAttribute('data-y', String(y.current));
            onLayout({ nativeEvent: { layout: { y: y.current } } });
        }, []);
        const node = React.useRef<HTMLElement | null>(null);
        const attrs: Record<string, unknown> = { ref: node };
        if (onPress && !disabled) attrs.onClick = () => onPress();
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (accessibilityRole === 'button') attrs.role = 'button';
        if (disabled) attrs['aria-disabled'] = 'true';
        return createElement(tag, attrs, children);
    };
    const TextInput = (props: Record<string, any>) => {
        React.useImperativeHandle(props.ref, () => ({ focus: () => seen.focused.push(props.accessibilityLabel) }));
        seen.type.set(props.accessibilityLabel, props.onChangeText);
        return null;
    };
    return {
        Platform: { OS: 'android', select: (o: any) => o.android ?? o.default }, useWindowDimensions: () => ({ width: 320, height: 640, scale: 2, fontScale: 1.3 }),
        View: el('div'), Text: el('span'), Pressable: el('button'), ScrollView: el('div'), TextInput,
        Modal: ({ children, visible }: any) => (visible ? createElement('div', null, children) : null),
        ActivityIndicator: () => null,
        StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {}, flatten: (s: unknown) => s },
        Alert: { alert: (_t: string, words?: string, buttons?: Array<{ onPress?: () => void }>) => { seen.alerts.push({ words, ok: buttons?.[0]?.onPress }); } },
        Linking: { openURL: vi.fn(), openSettings: vi.fn() }, Keyboard: { dismiss: vi.fn() },
    };
});
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: () => null }));
vi.mock('react-native-keyboard-controller', () => ({ KeyboardAvoidingView: ({ children }: any) => createElement('div', null, children) }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }) }));
vi.mock('@react-native-community/datetimepicker', () => ({ default: (p: any) => { seen.picked = p.onChange; return null; } }));
vi.mock('react-native-maps', () => ({
    default: (props: any) => { seen.mapPress = props.onPress; return createElement('div', null, props.children); },
    Marker: () => null, PROVIDER_DEFAULT: 'default',
}));
vi.mock('expo-location', () => ({ getForegroundPermissionsAsync: async () => ({ status: 'denied', canAskAgain: false }), getLastKnownPositionAsync: async () => null }));
vi.mock('expo-image-picker', () => ({
    requestMediaLibraryPermissionsAsync: async () => { seen.pickerOpens++; return { status: 'denied', granted: false }; },
    launchImageLibraryAsync: async () => { seen.pickerOpens++; return { canceled: true }; },
}));
vi.mock('expo-image-manipulator', () => ({}));
vi.mock('expo-haptics', () => ({ impactAsync: async () => {}, notificationAsync: async () => {}, selectionAsync: async () => {}, ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('../../app/ThemeContext', async () => {
    const m: any = await import('../../constants/colors');
    const colors = m.lightColors ?? m.default?.lightColors;
    return { useTheme: () => ({ theme: 'light', colors }), useStyles: (f: any) => f({ theme: 'light', colors }) };
});
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => ({ identity: { publicKey: 'me'.repeat(32) } }) }));
vi.mock('../db', () => ({
    createPost: vi.fn(), updateEvent: vi.fn(),
    fetchEventZone: vi.fn(async () => null), fetchEventZones: vi.fn(async () => []), isRouteMissing: () => false,
    fetchGroups: vi.fn(async () => []), getBalance: vi.fn(async () => ({ keeperOf: [] })), getTreasuries: vi.fn(async () => []),
}));
vi.mock('../use-node-profile', () => ({ useNodeProfile: () => ({ features: {} }) }));
vi.mock('../../components/EventCard', () => ({ EVENT_ACCENT: '#0a7' }));
vi.mock('../../components/AddressSearch', () => ({ AddressSearch: () => null }));

import { NewEventModal } from '../../components/NewEventModal';
import { createPost } from '../db';

let root: Root; let host: HTMLDivElement;
beforeEach(() => {
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
    seen.scrolls.length = 0; seen.alerts.length = 0; seen.focused.length = 0; seen.type.clear(); seen.pickerOpens = 0; seen.views = 0;
});
afterEach(() => { act(() => root.unmount()); host.remove(); });
const tick = () => new Promise((r) => setTimeout(r, 0));
const draw = () => act(async () => {
    root.render(createElement(NewEventModal, { visible: true, onClose: () => {}, onSuccess: () => {} } as any) as unknown as Parameters<Root['render']>[0]);
    await tick();
});
const submit = () => host.querySelector('[aria-label="Create event"]') as HTMLButtonElement;
const press = () => act(async () => { submit().click(); await tick(); });
const type = (label: string, v: string) => act(async () => { seen.type.get(label)!(v); });
/** Where the block headed `heading` starts, as laid out. */
const topOf = (heading: string) => {
    const label = [...host.querySelectorAll('span')].find((s) => s.textContent === heading)!;
    return Number(label.closest('[data-y]')!.getAttribute('data-y'));
};
const wentTo = (heading: string) => expect(seen.scrolls.at(-1)).toBe(topOf(heading) - 8);
const pickStart = async () => {
    await act(async () => { (host.querySelector('[aria-label^="STARTS *"]') as HTMLButtonElement).click(); });
    const day = new Date(Date.now() + 3 * 86_400_000);
    await act(async () => { seen.picked!({ type: 'set' }, day); });
    await act(async () => { seen.picked!({ type: 'set' }, day); });
};

describe('New Event with something missing: the button is pressed, and goes to the first of it', () => {
    it('an empty form: live, to the title, its words; OK puts the keyboard there; nothing sent', async () => {
        await draw();
        expect(submit().getAttribute('aria-disabled')).toBeNull();
        expect(submit().textContent).toBe('Create');
        await press();
        wentTo('TITLE *');
        expect(seen.alerts.map((a) => a.words)).toEqual(['Give the event a title.']);
        seen.alerts[0].ok!();
        expect(seen.focused).toEqual(['Event title']);
        expect(createPost).not.toHaveBeenCalled();
    });

    it('down the form in its order: start, place name, pin, then the photo', async () => {
        await draw();
        await type('Event title', 'Working bee');
        await press();
        wentTo('STARTS *');
        expect(seen.alerts.at(-1)?.words).toBe('Pick when the event starts.');

        await pickStart();
        await press();
        wentTo('PLACE NAME *');
        expect(seen.alerts.at(-1)?.words).toBe('Name the place, e.g. "The old bowls club".');

        await type('Place name', 'The hall');
        await press();
        wentTo('PIN ON THE MAP *');
        expect(seen.alerts.at(-1)?.words).toBe('Put a pin on the map so people can find it.');

        await act(async () => { seen.mapPress!({ nativeEvent: { coordinate: { latitude: -28.5, longitude: 153.5 } } }); await tick(); });
        // Only the photo is left: the button says so, and opens the photos.
        expect(submit().textContent).toBe('📷 Add a photo');
        const alerts = seen.alerts.length;
        await press();
        wentTo('PHOTO *');
        expect(seen.pickerOpens).toBeGreaterThan(0);
        expect(seen.alerts.slice(alerts).map((a) => a.words)).not.toContain('Give the event a title.');
        expect(createPost).not.toHaveBeenCalled();
    });
});

// @vitest-environment jsdom
/**
 * The phone's tag sheet (components/TagPicker.tsx, DESIGN-owner-seeding-tags-fable.md §4.4), rendered for real at 320 dp and
 * 1.3× text, in both themes: the review of #2663's points on the sheet. It shuts on its own (Android's back, Escape where a
 * keyboard has one) without reaching the screen under it; nothing in it submits anything; the button reads "+ Add" once;
 * every target is 44 dp; and the keyboard is down before the sheet opens and the search stays above it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const device = vi.hoisted(() => ({
    backHandlers: [] as Array<() => boolean>,
    keyboardDown: 0,
    /** Each Pressable drawn, what it says and the box it asks for. */
    theme: 'light' as 'light' | 'dark',
}));

vi.mock('react-native', () => {
    const flat = (style: unknown): Record<string, any> => Object.assign({}, ...[style].flat(4).filter((x) => x && typeof x === 'object'));
    const el = (tag: string) => function Host(props: Record<string, any>) {
        const { children, onPress, accessibilityLabel, accessibilityRole, testID, placeholder, value, onChangeText, onSubmitEditing, onKeyPress, style, hitSlop } = props;
        const attrs: Record<string, unknown> = {};
        if (testID) attrs['data-testid'] = testID;
        if (onPress) {
            attrs.onClick = (e: { stopPropagation(): void }) => { e.stopPropagation(); onPress({ stopPropagation() {} }); };
            const box = flat(style);
            attrs['data-press'] = 'true';
            attrs['data-min-h'] = box.minHeight ?? '';
            attrs['data-min-w'] = box.minWidth ?? '';
            attrs['data-slop'] = typeof hitSlop === 'number' ? hitSlop : '';
        }
        if (onChangeText) { attrs.onChange = (e: { target: { value: string } }) => onChangeText(e.target.value); attrs.value = value ?? ''; }
        if (onSubmitEditing) attrs['data-submits'] = 'true';
        if (onKeyPress || onSubmitEditing) {
            attrs.onKeyDown = (e: { key: string }) => {
                onKeyPress?.({ nativeEvent: { key: e.key } });
                if (e.key === 'Enter') onSubmitEditing?.();
            };
        }
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (accessibilityRole === 'button') attrs.role = 'button';
        if (placeholder) attrs.placeholder = placeholder;
        return createElement(tag, attrs, children);
    };
    return {
        Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
        View: el('div'), Text: el('span'), Pressable: el('button'), ScrollView: el('div'), TextInput: el('input'),
        Modal: ({ visible, children }: { visible: boolean; children?: unknown }) => (visible ? createElement('div', { 'data-modal': 'true' }, children as any) : null),
        // absoluteFill: as tall as the window it fills (the sheet's backdrop, a button too).
        StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: { minHeight: 568 }, absoluteFillObject: {}, flatten: flat },
        BackHandler: {
            addEventListener: (_name: string, cb: () => boolean) => {
                device.backHandlers.push(cb);
                return { remove() { device.backHandlers.splice(device.backHandlers.indexOf(cb), 1); } };
            },
        },
    };
});
vi.mock('react-native-keyboard-controller', () => ({
    KeyboardAvoidingView: ({ children, behavior }: { children?: unknown; behavior?: string }) => createElement('div', { 'data-keyboard-lift': behavior }, children as any),
    KeyboardController: { dismiss: async () => { device.keyboardDown++; } },
}));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: ({ name }: { name: string }) => createElement('i', { 'data-icon': name }) }));
vi.mock('expo-haptics', () => ({ impactAsync: async () => {}, notificationAsync: async () => {}, selectionAsync: async () => {}, ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors, darkColors } = await import('../../constants/colors');
    const palette = () => (device.theme === 'dark' ? darkColors : lightColors);
    return {
        useTheme: () => ({ theme: device.theme, colors: palette() }),
        useStyles: (make: (t: { theme: string; colors: unknown }) => unknown) => make({ theme: device.theme, colors: palette() }),
    };
});

import { TagPicker } from '../../components/TagPicker';
import { setLanguage, t, tagIndex, type LibraryLabel } from '@beanpool/core';
import ES_WORDS from '@beanpool/core/words/es.json';

let host: HTMLDivElement;
let root: Root;
let picked: string[][];
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    picked = [];
    device.backHandlers.length = 0;
    device.keyboardDown = 0;
    device.theme = 'light';
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

async function show(tags: string[] = []) {
    await act(async () => {
        root.render(createElement(TagPicker, {
            value: tags, onChange: (next: string[]) => { picked.push(next); }, category: 'food', title: 'Spare lemons', description: 'A bag of lemons',
        }) as any);
    });
}
async function press(el: Element | null, what: string) {
    expect(el, what).toBeTruthy();
    await act(async () => { (el as HTMLElement).click(); await new Promise((r) => setTimeout(r, 0)); });
}
const addButton = () => host.querySelector('[aria-label="+ Add tag"]');
const sheet = () => host.querySelector('[data-testid="tag-picker-sheet"]');
const search = () => host.querySelector('input[aria-label="Search tags"]') as HTMLInputElement | null;
async function typeInSearch(value: string) {
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search(), value);
        search()!.dispatchEvent(new Event('input', { bubbles: true }));
    });
}

describe('the tag sheet on the phone', () => {
    it('the button reads "+ Add", once', async () => {
        await show();
        expect(addButton()?.textContent).toBe('+ Add');
    });

    it("Android's back shuts the sheet and is spent there: the form under it stays", async () => {
        await show();
        await press(addButton(), '+ Add');
        expect(sheet()).toBeTruthy();
        expect(device.backHandlers).toHaveLength(1);
        let spent = false;
        await act(async () => { spent = device.backHandlers[device.backHandlers.length - 1](); });
        expect(spent).toBe(true);
        expect(sheet()).toBeNull();
        // Shut, it holds the back button no longer: back is the screen's again.
        expect(device.backHandlers).toHaveLength(0);
    });

    it('Escape (a keyboard on the web build) shuts the sheet and reaches nothing under it', async () => {
        const page = vi.fn();
        window.addEventListener('keydown', page);
        try {
            await show();
            await press(addButton(), '+ Add');
            await act(async () => { search()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
            expect(sheet()).toBeNull();
            expect(page).not.toHaveBeenCalled();
        } finally {
            window.removeEventListener('keydown', page);
        }
    });

    it('the search submits nothing: no return key on it reaches the composer', async () => {
        await show();
        await press(addButton(), '+ Add');
        expect(search()?.getAttribute('data-submits')).toBeNull();
    });

    it('a search in the words a tag is known by offers it, and a tap on it picks it', async () => {
        await show();
        await press(addButton(), '+ Add');
        await typeInSearch('lemon');
        await press(Array.from(sheet()!.querySelectorAll('[data-press]')).find((b) => b.textContent === 'Lemon') ?? null, 'Lemon');
        expect(picked).toEqual([['food.fruit.lemon']]);
    });

    it('the keyboard goes down before the sheet opens, and the sheet lifts with the root provider: no provider of its own', async () => {
        await show();
        await press(addButton(), '+ Add');
        expect(device.keyboardDown).toBe(1);
        expect(host.querySelector('[data-modal] [data-keyboard-lift="padding"]')).toBeTruthy();
    });

    for (const theme of ['light', 'dark'] as const) {
        it(`every target is at least 44 dp, in the ${theme} theme`, async () => {
            device.theme = theme;
            await show(['food.fruit.lemon']);
            await press(addButton(), '+ Add');
            await typeInSearch('lem');
            const targets = Array.from(host.querySelectorAll('[data-press]')).filter((b) => b.getAttribute('data-testid') !== 'tag-picker-sheet' && b.getAttribute('role') === 'button');
            expect(targets.length).toBeGreaterThan(3);
            for (const b of targets) {
                expect(Number(b.getAttribute('data-min-h')), `${b.textContent} height`).toBeGreaterThanOrEqual(44);
            }
        });
    }
});

describe('a tag the member types (DESIGN-tags-free-entry-fable.md §3, slice F2)', () => {
    const held = { tags: [] as string[], freeTags: [] as string[] };
    function Composer({ tags, freeTags, title }: { tags: string[]; freeTags: string[]; title?: string }) {
        const [nowTags, setTags] = useState(tags);
        const [nowFree, setFree] = useState(freeTags);
        held.tags = nowTags;
        held.freeTags = nowFree;
        return createElement(TagPicker, { value: nowTags, onChange: setTags, freeTags: nowFree, onFreeTagsChange: setFree, category: 'food', title });
    }
    async function compose(tags: string[] = [], freeTags: string[] = [], title?: string) {
        await act(async () => { root.render(createElement(Composer, { tags, freeTags, title }) as any); });
        await press(addButton(), '+ Add');
    }
    const key = (name: string) => act(async () => { search()!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })); });
    /** The clock moved on, by hand: past the wait a fresh Backspace needs, or by a held key's repeat. */
    const stillFor = (ms = 600) => { vi.setSystemTime(Date.now() + ms); };
    afterEach(() => { vi.useRealTimers(); });
    const done = () => press(host.querySelector('[aria-label="Done"]'), 'Done');
    const addRow = () => host.querySelector('[data-testid="tag-picker-add-typed"]');

    it('Enter makes the typed words a tag, the # shown and not stored; the sheet and the keyboard stay for the next', async () => {
        await compose();
        await typeInSearch('#2nd  Hand');
        await key('Enter');
        expect(held.freeTags).toEqual(['2nd hand']);
        expect(held.tags).toEqual([]);
        expect(search()!.value).toBe('');
        expect(sheet()).toBeTruthy();
        expect(host.querySelector('[aria-label="Remove #2nd hand"]')?.textContent).toContain('#2nd hand');
    });

    it('Enter on a library label picks the library tag, never a free twin', async () => {
        await compose();
        await typeInSearch('Lemons');
        await key('Enter');
        expect(held.tags).toEqual(['food.fruit.lemon']);
        expect(held.freeTags).toEqual([]);
    });

    it('a comma commits what is before it and leaves what follows', async () => {
        await compose();
        await typeInSearch('vintage, re');
        expect(held.freeTags).toEqual(['vintage']);
        expect(search()!.value).toBe(' re');
    });

    it('Done commits what is in the field and shuts the sheet', async () => {
        await compose();
        await typeInSearch('vintage');
        await done();
        expect(held.freeTags).toEqual(['vintage']);
        expect(sheet()).toBeNull();
    });

    it('a refused tag shows its words before anything is sent, and Done keeps the sheet open on them', async () => {
        await compose();
        await typeInSearch('me@example.org');
        expect(sheet()!.textContent).toContain('A tag is a word to find your listing by, not a contact');
        expect(addRow()).toBeNull();
        await done();
        expect(held.freeTags).toEqual([]);
        expect(sheet()).toBeTruthy();
        expect(search()!.value).toBe('me@example.org');
    });

    it('a word still being typed is not called too short until it is committed', async () => {
        await compose();
        await typeInSearch('a');
        expect(sheet()!.textContent).not.toContain('at least two letters');
        await key('Enter');
        expect(sheet()!.textContent).toContain('A tag needs at least two letters or numbers');
        await typeInSearch('ab');
        expect(sheet()!.textContent).not.toContain('at least two letters');
    });

    it('the cap, in words, on the kind that is full', async () => {
        await compose([], ['aa', 'bb', 'cc', 'dd', 'ee']);
        await typeInSearch('ff');
        expect(sheet()!.textContent).toContain('Five tags at most');
        await key('Enter');
        expect(held.freeTags).toHaveLength(5);
    });

    it('a tag taken off ends the words that stopped the last one: the sheet never says "at most" beside an Add row', async () => {
        await compose([], ['aa', 'bb', 'cc', 'dd', 'ee']);
        await typeInSearch('ff');
        await key('Enter');
        expect(sheet()!.textContent).toContain('Five tags at most');
        await press(host.querySelector('[aria-label="Remove #aa"]'), 'Remove #aa');
        expect(sheet()!.textContent).not.toContain('Five tags at most');
        expect(addRow()!.textContent).toContain('#ff');
    });

    const fiveFromTheLibrary = ['food.fruit.lemon', 'food.fruit.apple', 'food.fruit.orange', 'food.produce.herbs', 'food.preserve.jam'];
    const tapLime = () => press(Array.from(sheet()!.querySelectorAll('[role=button]')).find((b) => b.textContent === 'Lime') ?? null, 'Lime');

    it('a library tag taken off ends them too', async () => {
        await compose(fiveFromTheLibrary, [], 'Fresh limes');
        await tapLime();
        expect(sheet()!.textContent).toContain('Five tags at most');
        await press(host.querySelector('[aria-label="Remove Lemon"]'), 'Remove Lemon');
        expect(sheet()!.textContent).not.toContain('Five tags at most');
    });

    it('backspace on an empty field ends them too', async () => {
        await compose(fiveFromTheLibrary, [], 'Fresh limes');
        await tapLime();
        expect(sheet()!.textContent).toContain('Five tags at most');
        await key('Backspace');
        expect(held.tags).toHaveLength(4);
        expect(sheet()!.textContent).not.toContain('Five tags at most');
    });

    it('five of a kind leave the + Add for the other kind; ten leave none', async () => {
        const library = ['food.fruit.apple', 'food.fruit.orange', 'food.produce.herbs', 'food.preserve.jam', 'food.bakery.bread'];
        await compose(library);
        await typeInSearch('vintage');
        await key('Enter');
        expect(held.freeTags).toEqual(['vintage']);
        await act(async () => { root.render(null as any); });
        await act(async () => { root.render(createElement(Composer, { tags: library, freeTags: ['aa', 'bb', 'cc', 'dd', 'ee'] }) as any); });
        expect(addButton()).toBeNull();
    });

    it('the last row adds what is typed; a word the library has, or nothing typed, has no such row', async () => {
        await compose();
        expect(addRow()).toBeNull();
        await typeInSearch('2nd hand');
        expect(addRow()?.textContent).toContain('Add “#2nd hand”');
        await press(addRow(), 'the Add row');
        expect(held.freeTags).toEqual(['2nd hand']);
        await typeInSearch('lemon');
        expect(addRow()).toBeNull();
    });

    it('a plural has its label\'s row, and a tap on a result ends what was typed: Done does not put back one just taken off', async () => {
        await compose();
        await typeInSearch('lemons');
        const row = () => Array.from(sheet()!.querySelectorAll('[data-press]')).find((b) => b.textContent === 'Lemon') ?? null;
        await press(row(), 'Lemon');
        expect(held.tags).toEqual(['food.fruit.lemon']);
        expect(search()!.value).toBe('');
        await press(host.querySelector('[aria-label="Remove Lemon"]'), 'Remove Lemon');
        await done();
        expect(held.tags).toEqual([]);
    });

    it('backspace on an empty field takes the last chip off, the typed ones first; with words in the field it does not', async () => {
        await compose(['food.fruit.lemon'], ['aa']);
        await typeInSearch('b');
        stillFor();
        await key('Backspace');
        expect(held.freeTags).toEqual(['aa']);
        await typeInSearch('');
        stillFor();
        await key('Backspace');
        expect(held.freeTags).toEqual([]);
        stillFor();
        await key('Backspace');
        expect(held.tags).toEqual([]);
    });

    // React Native's key press has no repeat flag. The two orders it sends a deletion in (RN 0.83, ReactEditTextInputConnectionWrapper.kt):
    // deleteSurroundingText, and iOS, the key and then the text; setComposingText, a composing keyboard, the text and then the key.
    describe('only a fresh Backspace on a field already empty before it takes a chip (review of #2691, finding 2)', () => {
        const chips = () => ({ tags: held.tags, freeTags: held.freeTags });
        const before = { tags: ['food.fruit.lemon'], freeTags: ['aa', 'bb'] };
        const clearWord = async (repeatMs: number) => {
            await typeInSearch('ab');
            stillFor();
            await key('Backspace');
            await typeInSearch('a');
            stillFor(repeatMs);
            await key('Backspace');
            await typeInSearch('');
        };

        it.each([33, 50, 100, 400, 590])('a hold that clears a word and runs on takes no chip, repeating every %i ms', async (repeatMs) => {
            await compose(before.tags, before.freeTags);
            await clearWord(repeatMs);
            for (let i = 0; i < 60; i++) {
                stillFor(repeatMs);
                await key('Backspace');
            }
            expect(chips()).toEqual(before);
        });

        it('a hold from an empty field takes the one chip of its press, not one for the first repeat or those after', async () => {
            await compose(before.tags, before.freeTags);
            await key('Backspace');
            expect(chips()).toEqual({ tags: before.tags, freeTags: ['aa'] });
            stillFor(500);
            await key('Backspace');
            for (let i = 0; i < 60; i++) {
                stillFor(50);
                await key('Backspace');
            }
            expect(chips()).toEqual({ tags: before.tags, freeTags: ['aa'] });
        });

        it.each([0, 30])('a composing keyboard\'s last letter takes no chip: the text goes first, the key %i ms after', async (lagMs) => {
            await compose(before.tags, before.freeTags);
            await typeInSearch('a');
            stillFor();
            await typeInSearch('');
            stillFor(lagMs);
            await key('Backspace');
            expect(search()!.value).toBe('');
            expect(chips()).toEqual(before);
        });

        it('a single fresh Backspace on an empty field takes the last chip off, also just after a word was cleared and left', async () => {
            await compose(before.tags, before.freeTags);
            await clearWord(50);
            stillFor();
            await key('Backspace');
            expect(chips()).toEqual({ tags: before.tags, freeTags: ['aa'] });
        });

        it('a key let go and pressed again is fresh: the next chip goes', async () => {
            await compose(before.tags, before.freeTags);
            await key('Backspace');
            stillFor(50);
            await key('Backspace');
            expect(held.freeTags).toEqual(['aa']);
            stillFor();
            await key('Backspace');
            expect(held.freeTags).toEqual([]);
            expect(held.tags).toEqual(before.tags);
        });
    });

    it('its chip takes it off', async () => {
        await compose([], ['aa', 'bb']);
        await press(host.querySelector('[aria-label="Remove #aa"]'), 'Remove #aa');
        expect(held.freeTags).toEqual(['bb']);
    });

    it('the two hints are under the field', async () => {
        await compose();
        expect(sheet()!.textContent).toContain('Tags are public with your listing');
        expect(sheet()!.textContent).toContain('A tag you type is in your own words. Pick a library tag to be found in every language.');
    });

    it('a typed return reaches no composer: the sheet is its own Modal, and Return is spent on the tag', async () => {
        await compose();
        expect(search()?.getAttribute('data-submits')).toBe('true');
    });

    for (const theme of ['light', 'dark'] as const) {
        it(`every target is at least 44 dp with typed tags and the Add row, in the ${theme} theme`, async () => {
            device.theme = theme;
            await compose(['food.fruit.lemon'], ['2nd hand']);
            await typeInSearch('vintage');
            expect(addRow()).toBeTruthy();
            const targets = Array.from(host.querySelectorAll('[data-press]')).filter((b) => b.getAttribute('data-testid') !== 'tag-picker-sheet' && b.getAttribute('role') === 'button');
            expect(targets.length).toBeGreaterThan(3);
            for (const b of targets) expect(Number(b.getAttribute('data-min-h')), `${b.textContent} height`).toBeGreaterThanOrEqual(44);
        });
    }
});

describe("this community's typed tags (DESIGN-tags-free-entry-fable.md §3, §5, slice F3)", () => {
    const held = { tags: [] as string[], freeTags: [] as string[] };
    type Used = { tag: string; listings: number; mergeInto?: string }[];
    const USED: Used = [
        { tag: '2nd hand', listings: 12 }, { tag: 'handmade', listings: 1 }, { tag: 'lemon curd', listings: 2 }, { tag: 'lemon', listings: 9 },
        { tag: 'limones', listings: 0, mergeInto: 'food.fruit.lemon' },
    ];
    function Composer({ load }: { load: () => Promise<Used> }) {
        const [nowTags, setTags] = useState<string[]>([]);
        const [nowFree, setFree] = useState<string[]>([]);
        held.tags = nowTags;
        held.freeTags = nowFree;
        return createElement(TagPicker, { value: nowTags, onChange: setTags, freeTags: nowFree, onFreeTagsChange: setFree, category: 'food', communityTags: load });
    }
    async function compose(load: () => Promise<Used> = () => Promise.resolve(USED)) {
        await act(async () => { root.render(createElement(Composer, { load }) as any); });
        await press(addButton(), '+ Add');
        await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    }
    const key = (name: string) => act(async () => { search()!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })); });
    const usedHere = () => host.querySelector('[data-testid="tag-picker-used-here"]');
    const rows = (): HTMLButtonElement[] => Array.from(usedHere()?.querySelectorAll('button') ?? []);

    it('under the library matches, the tags used here that the typing reaches, with their counts', async () => {
        await compose();
        await typeInSearch('han');
        expect(usedHere()?.textContent).toContain('Tags used here');
        expect(rows().map((b) => b.textContent)).toEqual(['#2nd handUsed on 12 listings', '#handmadeUsed on 1 listing']);
    });

    it("a tap on one makes it the listing's tag, as typed", async () => {
        await compose();
        await typeInSearch('han');
        await press(rows()[1], '#handmade');
        expect(held.freeTags).toEqual(['handmade']);
        expect(held.tags).toEqual([]);
    });

    it("never shadows the library: a tag with a library label's letters is left to the library rows", async () => {
        await compose();
        await typeInSearch('lem');
        expect(rows().map((b) => b.textContent)).toEqual(['#lemon curdUsed on 2 listings']);
    });

    it('a merged tag shows as its library tag, and Enter on its word stores the library id', async () => {
        await compose();
        await typeInSearch('lim');
        expect(rows().map((b) => b.textContent)).toEqual(['Lemon#limones']);
        await typeInSearch('limones');
        await key('Enter');
        expect(held.tags).toEqual(['food.fruit.lemon']);
        expect(held.freeTags).toEqual([]);
    });

    it("none when the community's tags cannot be had: the field works as before", async () => {
        await compose(() => Promise.reject(new Error('offline')));
        await typeInSearch('han');
        expect(usedHere()).toBeNull();
        await key('Enter');
        expect(held.freeTags).toEqual(['han']);
    });

    for (const theme of ['light', 'dark'] as const) {
        it(`every row is a 44 dp target, in ${theme}`, async () => {
            device.theme = theme;
            await compose();
            await typeInSearch('han');
            expect(rows().length).toBe(2);
            for (const b of rows()) expect(Number(b.getAttribute('data-min-h')), `${b.textContent} height`).toBeGreaterThanOrEqual(44);
        });
    }
});

describe('"Did you mean …?": a word that is a library label in another language (DESIGN-tags-free-entry-fable.md §3, slice F5)', () => {
    const held = { tags: [] as string[], freeTags: [] as string[] };
    type Ask = (text: string) => Promise<LibraryLabel | null>;
    function Composer({ ask, tags }: { ask: Ask; tags: string[] }) {
        const [nowTags, setTags] = useState<string[]>(tags);
        const [nowFree, setFree] = useState<string[]>([]);
        held.tags = nowTags;
        held.freeTags = nowFree;
        return createElement(TagPicker, {
            value: nowTags, onChange: setTags, freeTags: nowFree, onFreeTagsChange: setFree, category: 'food',
            communityTags: () => Promise.resolve([]), libraryTagFor: ask,
        });
    }
    // The node as F5 answers, exactly and with the label's language (its pinned cases, test-free-tag-suggestions.ts §9).
    const ANSWERS: Record<string, LibraryLabel> = {
        laranja: { id: 'food.fruit.orange', lang: 'pt' },
        mist: { id: 'garden.soil.manure', lang: 'de' },
        pan: { id: 'food.bakery.bread', lang: 'es' },
        'limão': { id: 'food.fruit.lime', lang: 'pt' },
    };
    const node = () => vi.fn((text: string) => Promise.resolve(ANSWERS[text] ?? null));
    async function compose(ask: Ask, tags: string[] = []) {
        await act(async () => { root.render(createElement(Composer, { ask, tags }) as any); });
        await press(addButton(), '+ Add');
    }
    const key = (name: string) => act(async () => { search()!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })); });
    const still = () => act(async () => { await new Promise((r) => setTimeout(r, 500)); });
    const meant = () => host.querySelector('[data-testid="tag-picker-did-you-mean"]');

    it('a Portuguese label on a phone in another language: the library tag above "Add", asked once the field is still', async () => {
        const ask = node();
        await compose(ask);
        await typeInSearch('lar');
        await typeInSearch('laranja');
        expect(ask).not.toHaveBeenCalled();
        await still();
        expect(ask.mock.calls).toEqual([['laranja']]);
        expect(meant()?.textContent).toBe('Did you mean “Orange”? (Português)');
        const ids = Array.from(sheet()!.querySelectorAll('[data-testid^="tag-picker-"]')).map((el) => el.getAttribute('data-testid'));
        expect(ids.indexOf('tag-picker-did-you-mean')).toBeLessThan(ids.indexOf('tag-picker-add-typed'));
    });

    it("a tap on it holds the library tag and empties the field; Return instead adds the word as the member's own", async () => {
        await compose(node());
        await typeInSearch('laranja');
        await still();
        await press(meant(), 'Did you mean');
        expect(held.tags).toEqual(['food.fruit.orange']);
        expect(held.freeTags).toEqual([]);
        expect(search()!.value).toBe('');
        await typeInSearch('laranja');
        await key('Enter');
        expect(held.freeTags).toEqual(['laranja']);
    });

    it('none when the listing already holds the tag, for a word no language labels, or with the node unreachable', async () => {
        const ask = node();
        await compose(ask, ['food.fruit.orange']);
        await typeInSearch('laranja');
        await still();
        expect(ask).toHaveBeenCalledWith('laranja');
        expect(meant()).toBeNull();
        await typeInSearch('zzqx');
        await still();
        expect(meant()).toBeNull();
        act(() => root.unmount());
        root = createRoot(host);
        await compose(() => Promise.reject(new Error('offline')));
        await typeInSearch('laranja');
        await still();
        expect(meant()).toBeNull();
    });

    it('a failed ask is not kept as "none": the next time the field rests on the word it is asked again, and the row comes', async () => {
        const ask = vi.fn<Ask>()
            .mockImplementationOnce(() => Promise.reject(new Error('offline')))
            .mockImplementation((text) => Promise.resolve(ANSWERS[text] ?? null));
        await compose(ask);
        await typeInSearch('laranja');
        await still();
        expect(meant()).toBeNull();
        await typeInSearch('zzqx');
        await still();
        await typeInSearch('laranja');
        await still();
        expect(meant()?.textContent).toBe('Did you mean “Orange”? (Português)');
        expect(ask.mock.calls.map(([q]) => q)).toEqual(['laranja', 'zzqx', 'laranja']);
    });

    it('pan on an English phone: its own search lists frying pans, so no row (and the node is never asked)', async () => {
        const ask = node();
        await compose(ask);
        await typeInSearch('pan');
        await still();
        expect(sheet()!.textContent).toContain('Frying pans');
        expect(meant()).toBeNull();
        expect(host.querySelector('[data-testid="tag-picker-add-typed"]')?.textContent).toContain('Add “#pan”');
        expect(ask).not.toHaveBeenCalled();
    });

    it('mist on an English phone: nothing of its own lists it, so the row names the German label in its own name', async () => {
        await compose(node());
        await typeInSearch('mist');
        await still();
        expect(meant()?.textContent).toBe('Did you mean “Manure”? (Deutsch)');
    });

    it('limão on a Spanish phone (its real words): no Spanish row for it, so the row offers lime, read in Portuguese', async () => {
        try {
            setLanguage('es', [ES_WORDS]);
            const ask = node();
            await act(async () => { root.render(createElement(Composer, { ask, tags: [] }) as any); });
            await press(host.querySelector(`[aria-label="${t('+ Add tag')}"]`), '+ Add');
            const field = host.querySelector(`input[aria-label="${t('Search tags')}"]`) as HTMLInputElement;
            await act(async () => {
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'limão');
                field.dispatchEvent(new Event('input', { bubbles: true }));
            });
            await still();
            expect(tagIndex().search('limão', 12)).toEqual([]);
            expect(ask).toHaveBeenCalledWith('limão');
            expect(meant()?.textContent).toContain('“Lima”');
            expect(meant()?.textContent).toContain('(Português)');
        } finally {
            setLanguage('en');
        }
    });

    for (const theme of ['light', 'dark'] as const) {
        it(`the row is a 44 dp target, in ${theme}`, async () => {
            device.theme = theme;
            await compose(node());
            await typeInSearch('laranja');
            await still();
            expect(Number(meant()!.getAttribute('data-min-h'))).toBeGreaterThanOrEqual(44);
        });
    }
});

describe("freeOnly: the member's own tags alone (Learn's pages, which carry no library ids)", () => {
    const held = { freeTags: [] as string[], libraryAsked: 0, communityAsked: 0 };
    function Learn({ freeTags }: { freeTags: string[] }) {
        const [now, setNow] = useState(freeTags);
        held.freeTags = now;
        return createElement(TagPicker, {
            freeOnly: true, onChange: () => { throw new Error('no library tag in a free-only field'); }, freeTags: now, onFreeTagsChange: setNow,
            hints: ['Tags help people find this page in Learn. Everyone can see them.'],
            communityTags: async () => { held.communityAsked++; return []; },
            libraryTagFor: async () => { held.libraryAsked++; return null; },
        });
    }
    const field = () => host.querySelector('input[aria-label="Type a tag"]') as HTMLInputElement | null;
    async function typeTag(value: string) {
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), value);
            field()!.dispatchEvent(new Event('input', { bubbles: true }));
        });
    }
    const enter = () => act(async () => { field()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); });

    it("a library label typed is the member's own word; no library row, suggestion, category or community tag is offered", async () => {
        Object.assign(held, { freeTags: [], libraryAsked: 0, communityAsked: 0 });
        await act(async () => { root.render(createElement(Learn, { freeTags: [] }) as any); });
        await press(addButton(), '+ Add');
        expect(field()?.getAttribute('placeholder')).toBe('Type a tag');
        expect(sheet()!.textContent).toContain('Tags help people find this page in Learn. Everyone can see them.');
        expect(sheet()!.textContent).not.toContain('Tags are public with your listing');
        await typeTag('Lemons');
        await act(async () => { await new Promise((r) => setTimeout(r, 900)); });
        expect(host.querySelector('[data-testid="tag-picker-did-you-mean"]')).toBeNull();
        expect(sheet()!.textContent).not.toContain('Search results');
        await enter();
        expect(held.freeTags).toEqual(['lemons']);
        expect(held.libraryAsked).toBe(0);
        expect(held.communityAsked).toBe(0);
    });

    it('opens on the tags held, and each comes off by its chip', async () => {
        await act(async () => { root.render(createElement(Learn, { freeTags: ['tip', 'bulk waste'] }) as any); });
        await press(host.querySelector('[aria-label="Remove #tip"]'), 'Remove #tip');
        expect(held.freeTags).toEqual(['bulk waste']);
    });
});

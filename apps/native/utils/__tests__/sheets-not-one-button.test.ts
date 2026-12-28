// @vitest-environment jsdom
/**
 * A sheet's choices are each their own element to VoiceOver. A Pressable is one element whatever is inside it, so a backdrop
 * drawn AROUND its sheet makes the whole sheet one Close button: Camera, Gallery and the avatars of the Profile Photo sheet
 * could not be reached on an iPhone (walk of 1.4.12, part C). The backdrop goes beside the sheet (components/SheetBackdrop.tsx).
 *
 * The Profile Photo sheet is drawn for real and read as an iPhone reads it; every other sheet is held to the same by its source.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.hoisted(() => {
    const Loader = (process as any).getBuiltinModule('node:module');
    for (const ext of ['.jpg', '.png']) Loader._extensions[ext] = (m: { exports: unknown }) => { m.exports = 1; };
});
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('react-native', () => {
    const draw = (kind: string) => ({ children, onPress, accessible, accessibilityLabel, style }: Record<string, any>) => createElement('div', {
        // One element to VoiceOver: a Pressable unless it says not, and a Text; a View or a ScrollView only if it says so.
        'data-one': String(accessible ?? (kind === 'Pressable' || kind === 'Text')),
        'data-name': accessibilityLabel,
        'data-fill': String(!!style?.fill),
        onClick: onPress ? (e: { stopPropagation(): void }) => { e.stopPropagation(); onPress({ stopPropagation() {} }); } : undefined,
    }, children);
    return {
        Platform: { OS: 'ios' }, View: draw('View'), Text: draw('Text'), Pressable: draw('Pressable'), ScrollView: draw('ScrollView'),
        Modal: ({ visible, children }: any) => (visible ? createElement('section', null, children) : null),
        Image: () => null, ActivityIndicator: () => null, Alert: { alert() {} },
        StyleSheet: { create: (s: unknown) => s, absoluteFill: { fill: true } },
        useWindowDimensions: () => ({ width: 390, height: 844 }),
    };
});
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }) }));
vi.mock('expo-image-picker', () => ({}));
vi.mock('../picture-crop', () => ({ pickPicture: async () => null }));
vi.mock('../../components/PictureCrop', () => ({ PictureCropView: () => null }));

import { AvatarPickerSheet } from '../../components/AvatarPickerSheet';
import { BUNDLED_AVATARS } from '../bundled-avatars';

let root: Root | undefined;
afterEach(() => { act(() => root?.unmount()); root = undefined; });

/** What VoiceOver stops at, in order: the outermost elements only, since nothing inside one can be reached. */
function stops(node: Element): Element[] {
    return Array.from(node.children).flatMap((el) => (el.getAttribute('data-one') === 'true' ? [el] : stops(el)));
}
const said = (el: Element) => el.getAttribute('data-name') ?? el.textContent ?? '';

describe('the Profile Photo sheet', () => {
    const open = () => {
        const host = document.createElement('div');
        const closed = vi.fn();
        root = createRoot(host);
        act(() => { root!.render(createElement(AvatarPickerSheet, { visible: true, onClose: closed, onSelectImage: () => {} }) as any); });
        return { host, closed };
    };

    it('reads as its own choices, each by its name, and Close is one of them', () => {
        const names = stops(open().host).map(said);
        expect(names).toEqual(expect.arrayContaining(['Close', 'Profile Photo', 'Take photo with camera', 'Choose photo from gallery']));
        expect(names.filter((n) => /^Select .+ avatar$/.test(n))).toHaveLength(BUNDLED_AVATARS.length);
    });

    it('a tap beside the sheet closes it; a tap on the sheet does not', () => {
        const { host, closed } = open();
        const click = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
        click(Array.from(host.querySelectorAll('[data-one]')).find((el) => said(el) === 'Profile Photo')!);
        expect(closed).not.toHaveBeenCalled();
        const backdrop = host.querySelector('[data-fill="true"]')!;
        expect(said(backdrop)).toBe('Close');
        click(backdrop);
        expect(closed).toHaveBeenCalledTimes(1);
    });
});

/** Not a sheet: the photo seen whole. Every element of it closes it, and the one VoiceOver reads says so. */
const NOT_A_SHEET = [['app/chat/[id].tsx', "t('Dismiss full-size photo')"]] as const;

/** Every press target that holds other controls: in a window of its own, or around a part whose only press is to do nothing. */
function wrappers(file: string, source: string): string[] {
    // Neither a window nor a press that only stops another: nothing to find, so not read further (most of the app).
    if (!/Modal|stopPropagation|=>\s*(\{\s*\}|undefined)/.test(source)) return [];
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const found: string[] = [];
    const attr = (el: ts.JsxOpeningLikeElement, name: string) => el.attributes.properties.find((a): a is ts.JsxAttribute => ts.isJsxAttribute(a) && a.name.getText() === name)?.initializer?.getText();
    const presses = (el: ts.JsxOpeningLikeElement) => /^(Animated\.)?(Pressable|Touchable\w+)$/.test(el.tagName.getText());
    const opening = (n: ts.Node) => (ts.isJsxElement(n) ? n.openingElement : ts.isJsxSelfClosingElement(n) ? n : null);
    /** A press that is there only to stop the one around it. */
    const stopsOnly = (el: ts.JsxOpeningLikeElement) => /^\{\(?\w*\)? => (\{\s*\}|undefined|\w+\.stopPropagation\(\))\}$/.test(attr(el, 'onPress') ?? '');
    const visit = (n: ts.Node, inWindow: boolean): void => {
        const el = opening(n);
        const here = inWindow || (!!el && /Modal$/.test(el.tagName.getText()));
        if (el && ts.isJsxElement(n) && presses(el) && attr(el, 'accessible') !== '{false}') {
            let holds = false;
            const look = (m: ts.Node): void => {
                const inner = m === n ? null : opening(m);
                if (inner && (presses(inner) || !!attr(inner, 'onPress') || /(TextInput|Switch)$/.test(inner.tagName.getText()))) holds = true;
                ts.forEachChild(m, look);
            };
            look(n);
            const label = attr(el, 'accessibilityLabel') ?? '';
            if (holds && (here || stopsOnly(el)) && !NOT_A_SHEET.some(([f, l]) => f === file && label.includes(l))) {
                found.push(`${file}:${tree.getLineAndCharacterOfPosition(n.getStart()).line + 1} <${el.tagName.getText()}> ${label}`);
            }
        }
        ts.forEachChild(n, (c) => visit(c, here));
    };
    visit(tree, false);
    return found;
}

describe('every sheet in the app', () => {
    it('has its backdrop beside it, not around it', () => {
        const app = path.resolve(__dirname, '../..');
        const files = (dir: string): string[] => readdirSync(path.join(app, dir), { withFileTypes: true }).flatMap((f) =>
            f.isDirectory() ? files(path.join(dir, f.name)) : f.name.endsWith('.tsx') ? [path.join(dir, f.name)] : []);
        const all = [...files('app'), ...files('components')];
        expect(all.length).toBeGreaterThan(200);
        expect(all.flatMap((f) => wrappers(f, readFileSync(path.join(app, f), 'utf8')))).toEqual([]);
    }, 30_000);

    it('the reading finds the mistake where it is made', () => {
        const sheet = (open: string, close: string) => `const a = <Modal>${open}<View><Pressable onPress={save}><Text>Save</Text></Pressable></View>${close}</Modal>;`;
        expect(wrappers('a.tsx', sheet('<Pressable onPress={onClose}>', '</Pressable>'))).toHaveLength(1);
        expect(wrappers('a.tsx', sheet('<View><SheetBackdrop onPress={onClose} />', '</View>'))).toEqual([]);
        // A dialog drawn in the page, not in a window: known by the press that only stops the backdrop's.
        expect(wrappers('a.tsx', 'const a = <Pressable onPress={(e) => e.stopPropagation()}><TextInput /></Pressable>;')).toHaveLength(1);
    });
});

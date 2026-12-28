// @vitest-environment jsdom
/**
 * The bell sheet's way-back line drawn (components/WayBackBellLine.tsx, slice B1 of DESIGN-notify-and-backup-asks-fable-amend2.md
 * §12.3; the first design §5.2 "After ×"): "No way back in yet. Keep one ›" once Home's card has been put away, until a way
 * back is kept, never while the card is still up, nowhere with no reminder. What is kept is the one answer's to say
 * (utils/way-back-answer.ts, the real one, over what each keeper lists here). In every colour set the app draws (light and
 * dark among them), on the sheet's card: the words and the link readable (4.5:1), the row wrapping at 320 dp with 1.3x
 * text, a 44 dp target, one button that reads its own words, and a tap that opens Account Protection and closes the sheet.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { openInTheRootStack } from './root-stack-stand-in';
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('react-native', () => {
    const flat = (style: unknown): Record<string, unknown> => Object.assign({}, ...[style].flat(4).filter(Boolean));
    const el = (tag: string) => (props: Record<string, any>) => {
        const { children, onPress, accessibilityLabel, accessibilityRole, testID } = props;
        const attrs: Record<string, unknown> = {};
        if (onPress) attrs.onClick = () => onPress();
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (accessibilityRole === 'button') attrs.role = 'button';
        if (testID) attrs['data-testid'] = testID;
        const style = typeof props.style === 'function' ? props.style({ pressed: false }) : props.style;
        attrs['data-style'] = JSON.stringify(flat(style));
        return createElement(tag, attrs, children);
    };
    return { Platform: { OS: 'android' }, View: el('div'), Text: el('span'), Pressable: el('button'), StyleSheet: { create: (s: unknown) => s } };
});
const pushed = vi.hoisted(() => ({ to: [] as unknown[], backTo: [] as unknown[] }));
vi.mock('expo-router', () => ({ router: { push: (to: unknown) => { pushed.to.push(to); }, dismissTo: (to: unknown) => { pushed.backTo.push(to); } } }));
/** What each keeper says: null is no answer. `here`/`away`: the sign-ins the community in use, and any other, keeps a copy for. */
const NOTHING_KEPT = vi.hoisted(() => ({ vault: false, vaultLists: [] as string[] | null, said: false as boolean | null, here: [] as string[] | null, away: [] as string[] | null }));
const mem = vi.hoisted(() => ({ async: new Map<string, string>(), says: { ...NOTHING_KEPT }, asked: [] as string[] }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: vi.fn(async (key: string) => mem.async.get(key) ?? null),
        setItem: vi.fn(async (key: string, value: string) => { mem.async.set(key, value); }),
        removeItem: vi.fn(async (key: string) => { mem.async.delete(key); }),
    },
}));
vi.mock('expo-secure-store', () => ({
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6, getItemAsync: async () => null, setItemAsync: async () => undefined, deleteItemAsync: async () => undefined,
}));
vi.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
vi.mock('../vault', () => ({
    hasVault: () => true,
    vaultCopyKnowledge: vi.fn(async () => (mem.says.vault ? 'known' : 'unknown')),
    vaultSignInCopyKnown: vi.fn(async () => mem.says.vault),
    vaultStatus: vi.fn(async () => { if (!mem.says.vaultLists) throw new Error('no answer'); return { providers: mem.says.vaultLists, copies: [], holds: [] }; }),
}));
vi.mock('../vault-move', () => ({
    communityCopyStatus: vi.fn(async (_who: unknown, url: string) => {
        mem.asked.push(url);
        const kept = url === 'https://riverside.example' ? mem.says.here : mem.says.away;
        return kept && { providers: kept, generation: 1 };
    }),
    pendingCommunityRemovals: vi.fn(async () => []),
}));
vi.mock('../node-post', () => ({
    anchorUrl: vi.fn(async () => 'https://riverside.example'),
    signedPost: vi.fn(async () => { throw new Error('offline'); }),
    signedGet: vi.fn(async () => {
        if (mem.says.said === null) throw new Error('offline');
        const me = { standing: 'member', joinedAt: '2026-11-01T00:00:00Z', wayBack: 'words', wordsKept: mem.says.said };
        return new Response(JSON.stringify({ generatedAt: '', profile: 'local', features: {}, cards: {}, layout: null, me }), { status: 200 });
    }),
}));
// The line's answer, watched: the real schedule, wrapped so a draw can wait until the line has asked it. Made when the line
// first imports the module (as the sheet opens), never at the top of this file, so the first row still pays the cold load.
const spied = vi.hoisted(() => ({ schedule: undefined as undefined | Mock, kinds: [] as string[] }));
vi.mock('../one-way-back', async (importOriginal) => {
    const real = await importOriginal<typeof import('../one-way-back')>();
    spied.schedule = vi.fn(real.oneWayBackSchedule);
    return { ...real, oneWayBackSchedule: spied.schedule };
});
// The one answer, watched as it lands: a reminder that is done goes by it alone, with no schedule left to ask.
vi.mock('../way-back-answer', async (importOriginal) => {
    const real = await importOriginal<typeof import('../way-back-answer')>();
    return {
        ...real,
        readWayBack: async (...args: Parameters<typeof real.readWayBack>) => {
            const answer = await real.readWayBack(...args);
            spied.kinds.push(answer.kind);
            return answer;
        },
    };
});

const { WayBackBellLine } = await import('../../components/WayBackBellLine');
const { oneWayBackStoreKey, wordsWrittenDownStoreKey } = await import('../storage-keys');
const { COLOUR_SETS } = await import('../../constants/colors');
const { PSEUDO_LANG, pseudoLocalise, setLanguage } = await import('@beanpool/core');
const { resetWayBackAnswersForTests } = await import('../way-back-answer');

const KEY = 'a'.repeat(64);
const NOW = Date.parse('2026-11-21T02:00:00Z');
const URL_A = 'https://riverside.example';
const AWAY = 'https://castle.example';
const ME = { publicKey: KEY, privateKey: 'not-a-key', callsign: 'Ana' } as never;

let root: Root | null = null;
let host: HTMLElement | null = null;
beforeEach(() => {
    mem.async.clear();
    Object.assign(mem.says, NOTHING_KEPT);
    mem.asked.length = 0;
    resetWayBackAnswersForTests();
    pushed.to.length = 0;
    pushed.backTo.length = 0;
    openInTheRootStack('(tabs)', 'post/[id]');
});
afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    root = null;
    host = null;
    setLanguage('en');
});
/** Whether the reminder on this phone is done: the line then goes by the one answer alone. */
const isDone = () => !!JSON.parse(mem.async.get(oneWayBackStoreKey(KEY)) ?? '{}').done;
/** How many times the line has asked the schedule (the one answer, for a reminder that is done), and what it answered last. */
const asked = () => (isDone() ? spied.kinds.length : spied.schedule?.mock.calls.length ?? 0);
const lastAnswer = () => (isDone() ? { bell: spied.kinds.at(-1) === 'nothing' } : spied.schedule?.mock.results.at(-1)?.value as { bell?: boolean } | null | undefined);
const WAIT = { timeout: 4_000, interval: 5 };
/**
 * Draws, then waits on the outcome, never on a count of ticks: the line loads the record and the key vault as the sheet
 * opens (two imports, however long a cold load takes), so a draw waits until the line has asked the schedule for THIS
 * draw, then until the sheet shows that answer (the line, or none). A row that expects no line is measured after the read,
 * never before it; a read that fails never answers, and the wait says so. `reads: false` where no read should start.
 */
async function draw(node: ReactNode, { reads = true } = {}) {
    const before = asked();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(node as Parameters<Root['render']>[0]); });
    if (!reads) return;
    await act(async () => { await vi.waitFor(() => expect(asked()).toBeGreaterThan(before), WAIT); });
    const answer = !!lastAnswer()?.bell;
    await vi.waitFor(() => expect(line() !== null).toBe(answer), WAIT);
}
const styleOf = (e: Element | null) => JSON.parse(e?.getAttribute('data-style') ?? '{}') as Record<string, any>;
const line = () => host?.querySelector('[data-testid="bell-way-back"]') ?? null;
const record = (over: Record<string, unknown>) => mem.async.set(oneWayBackStoreKey(KEY), JSON.stringify({ url: URL_A, joinedAt: NOW - 3 * 86_400_000, ...over }));

function contrast(fg: string, bg: string): number {
    const lum = (hex: string) => {
        const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
            .map(x => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [a, b] = [lum(fg), lum(bg)];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe('when the line is there', () => {
    it.each([
        ['put away, nothing kept: the line', { dismissedAt: NOW - 86_400_000 }, {}, true],
        ['still up on Home (never put away): no line, the card says it', {}, {}, false],
        ['done (a sign-in added, or I still have my 12 words): no line', { dismissedAt: NOW - 86_400_000, done: 'checked' }, {}, false],
        ['a sign-in\'s copy at the key vault: no line', { dismissedAt: NOW - 86_400_000 }, { vault: true }, false],
        ['a copy the key vault lists that this phone had no note of: no line', { dismissedAt: NOW - 86_400_000 }, { vaultLists: ['google'] }, false],
        ['a copy at the community in use: no line', { dismissedAt: NOW - 86_400_000 }, { here: ['google'] }, false],
        ['a copy at the reminder\'s own community, another one: no line', { url: AWAY, dismissedAt: NOW - 86_400_000 }, { away: ['google'] }, false],
        ['nothing at the reminder\'s own community either: the line', { url: AWAY, dismissedAt: NOW - 86_400_000 }, {}, true],
        ['that community doesn\'t answer: not known, so no line', { url: AWAY, dismissedAt: NOW - 86_400_000 }, { away: null }, false],
        ['the community in use doesn\'t answer: not known, so no line', { dismissedAt: NOW - 86_400_000 }, { here: null }, false],
        ['the key vault doesn\'t answer: not known, so no line', { dismissedAt: NOW - 86_400_000 }, { vaultLists: null }, false],
        ['said on the account, from another device: no line', { dismissedAt: NOW - 86_400_000 }, { said: true }, false],
        ['marked linked, and no copy anywhere: the line', { done: 'linked' }, {}, true],
        ['marked linked, and its community keeps the copy: no line', { url: AWAY, done: 'linked' }, { away: ['google'] }, false],
        ['marked linked, and its community doesn\'t answer: no line', { url: AWAY, done: 'linked' }, { away: null }, false],
        ['the words said written down in Ways back: no line', { dismissedAt: NOW - 86_400_000 }, { written: '1' }, false],
        ['taken back in Ways back: the line again', { dismissedAt: NOW - 86_400_000 }, { written: '0' }, true],
    ] as const)('%s', async (_name, rec, over, shown) => {
        record(rec);
        const { written, ...says } = over as { written?: string };
        Object.assign(mem.says, says);
        if (written) mem.async.set(wordsWrittenDownStoreKey(KEY), written);
        await draw(createElement(WayBackBellLine, { identity: ME, colors: COLOUR_SETS.light }));
        expect(line() !== null).toBe(shown);
    });

    it('no reminder on this phone, or no account: nothing', async () => {
        await draw(createElement(WayBackBellLine, { identity: ME, colors: COLOUR_SETS.light }));
        expect(line()).toBeNull();
        act(() => root?.unmount());
        host?.remove();
        record({ dismissedAt: NOW - 86_400_000 });
        const before = asked();
        await draw(createElement(WayBackBellLine, { identity: null, colors: COLOUR_SETS.light }), { reads: false });
        expect(line()).toBeNull();
        // Nothing because nothing is read with no account (the effect says so as it runs), not because a read hadn't finished.
        expect(asked()).toBe(before);
    });
});

describe('the line drawn in every colour set, at 320 dp with 1.3x text', () => {
    for (const [set, colors] of Object.entries(COLOUR_SETS)) {
        it(`${set}: readable words and link on the sheet, a 44 dp target, a wrapping row`, async () => {
            record({ dismissedAt: NOW - 86_400_000 });
            await draw(createElement('div', { style: { width: 320, fontSize: '130%' } }, createElement(WayBackBellLine, { identity: ME, colors })));
            const row = line();
            expect(row).not.toBeNull();
            expect(styleOf(row)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
            const words = row!.querySelector('span');
            expect(words?.textContent).toBe('No way back in yet.');
            const link = row!.querySelector('[role="button"]');
            expect(link?.getAttribute('aria-label')).toBe('Keep one');
            expect(link?.textContent).toBe('Keep one ›');
            expect(styleOf(link).minHeight).toBeGreaterThanOrEqual(44);
            const sheet = colors.surface.card;
            expect(contrast(styleOf(words).color, sheet), `${set} words`).toBeGreaterThanOrEqual(4.5);
            expect(contrast(styleOf(link!.querySelector('span')).color, sheet), `${set} link`).toBeGreaterThanOrEqual(4.5);
        });
    }

    it('every word through t(): the pseudo-locale draws its brackets', async () => {
        setLanguage(PSEUDO_LANG);
        record({ dismissedAt: NOW - 86_400_000 });
        await draw(createElement(WayBackBellLine, { identity: ME, colors: COLOUR_SETS.light }));
        expect(line()?.textContent).toContain(pseudoLocalise('No way back in yet.'));
        expect(line()?.textContent).toContain(pseudoLocalise('Keep one'));
    });
});

describe('Keep one', () => {
    it('opens Account Protection and closes the sheet', async () => {
        record({ dismissedAt: NOW - 86_400_000 });
        const onOpen = vi.fn();
        await draw(createElement(WayBackBellLine, { identity: ME, colors: COLOUR_SETS.light, onOpen }));
        await act(async () => { (line()!.querySelector('[role="button"]') as HTMLButtonElement).click(); });
        expect(onOpen).toHaveBeenCalledTimes(1);
        expect(pushed.backTo).toEqual([{ pathname: '/(tabs)/settings', params: { section: 'protection' } }]);
        expect(pushed.to).toEqual([]);
    });
});

describe('the asking is bounded', () => {
    it('the sheet opened ten times in half an hour asks each community once; after it, once more', async () => {
        vi.useFakeTimers({ toFake: ['Date'], now: NOW });
        try {
            record({ url: AWAY, dismissedAt: NOW - 86_400_000 });
            for (let i = 0; i < 10; i++) {
                await draw(createElement(WayBackBellLine, { identity: ME, colors: COLOUR_SETS.light }));
                expect(line()).not.toBeNull();
                act(() => root?.unmount());
                host?.remove();
                vi.setSystemTime(Date.now() + 2 * 60_000);
            }
            expect([...mem.asked].sort()).toEqual([AWAY, URL_A]);
            vi.setSystemTime(NOW + 30 * 60_000);
            await draw(createElement(WayBackBellLine, { identity: ME, colors: COLOUR_SETS.light }));
            expect([...mem.asked].sort()).toEqual([AWAY, AWAY, URL_A, URL_A]);
        } finally {
            vi.useRealTimers();
        }
    });
});

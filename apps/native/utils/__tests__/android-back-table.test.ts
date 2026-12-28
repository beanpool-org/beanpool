// @vitest-environment jsdom
/**
 * Android's Back, one table (sweep 23 Dec 2026, RESULT-walk-app-sweep.md A1, A2, A3).
 *
 * THE RULE: Back always goes back one step the way the member came: it closes the sheet on top, leaves a page drawn inside a
 * screen for the list it was opened from, or returns to the screen that opened this one. It leaves the app only from the
 * first screen with nothing open, never from a page that has somewhere to go back to.
 *
 * What broke it, as walked on Android: the tabs were set to backBehavior "none", so Back from Settings, the Pulse or People
 * (tabs with no button in the bar, opened from a button) and from any tab reached from another closed the app (A1); a Settings
 * page (Notification Preferences, "Use this name and photo…") has its own Back button but answered Android's Back with the
 * tabs' rule, out of the app (A2); and six sheets had no onRequestClose, so Back did nothing while they showed (A3).
 *
 * Each part reads what the phone runs:
 * - the tabs: React Navigation's real TabRouter under expo-router's own override of it (what `<Tabs>` builds), with the
 *   backBehavior and the tab names read from app/(tabs)/_layout.tsx and the folder, and the actions expo-router sends for
 *   router.push / navigate (NAVIGATE on a tab navigator) and router.replace (REPLACE), then Back (GO_BACK). A GO_BACK the tabs
 *   can't take goes to the root stack, where the tabs are the first screen: the app closes;
 * - the pages drawn inside a screen: utils/in-screen-back.ts's rules, every Settings page found in settings.tsx, and the real
 *   useInScreenBack hook with Android's listeners asked newest first, as React Native asks them;
 * - the sheets: every <Modal> and <LightBarModal> in the phone's own files, parsed with TypeScript.
 * What it can't see: the Back press itself on a device (walked on the emulator for the PR), and iOS, which has no Back button.
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TabRouter } from '@react-navigation/routers';
import { tabRouterOverride } from 'expo-router/build/layouts/TabRouter';
import { SETTINGS_SECTIONS, chatMessagesBack, chatRequestsShown, settingsBack, settingsPart, signOutStepOn, type ChatPlace, type SettingsMode, type SettingsPlace, type SignOutStep } from '../in-screen-back';
import { useInScreenBack } from '../use-in-screen-back';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const NATIVE = path.join(__dirname, '..', '..');
const read = (rel: string) => fs.readFileSync(path.join(NATIVE, rel), 'utf8');

// ─── 1. The tabs ───────────────────────────────────────────────────────────────────────────────────────────────────────

const LAYOUT = read('app/(tabs)/_layout.tsx');
const BACK_BEHAVIOR = /<Tabs\s+backBehavior="([a-zA-Z]+)"/.exec(LAYOUT)?.[1];
/**
 * The tabs in the order the phone holds them: the layout's <Tabs.Screen> first, as declared, then any other file in
 * app/(tabs) (expo-router adds every one; a hidden one has `href: null`). Home ('index') is first, where the app opens.
 * The order matters: expo-router's REPLACE reads a tab's place in it.
 */
const DECLARED = [...LAYOUT.matchAll(/<Tabs\.Screen\s+name="([^"]+)"/g)].map((m) => m[1]);
const TAB_NAMES = [...DECLARED, ...fs.readdirSync(path.join(NATIVE, 'app/(tabs)'))
    .filter((f) => f.endsWith('.tsx') && !f.startsWith('_'))
    .map((f) => f.replace(/\.tsx$/, ''))
    .filter((n) => !DECLARED.includes(n))];
/** What the app does when the tabs can't go back: they are the root stack's first screen, so Android closes the app. */
const LEAVES = '(leaves the app)';

type TabState = any;
const tabRouter = tabRouterOverride(TabRouter({ backBehavior: BACK_BEHAVIOR as any }) as any) as any;
const OPTIONS = { routeNames: TAB_NAMES, routeParamList: {}, routeGetIdList: {} };
const opened = (): TabState => tabRouter.getInitialState(OPTIONS);
const act_ = (state: TabState, action: object): TabState => {
    const next = tabRouter.getStateForAction(state, action, OPTIONS);
    if (!next) throw new Error(`the tabs refused ${JSON.stringify(action)}`);
    return next;
};
/** router.push / router.navigate to a tab: expo-router turns PUSH into NAVIGATE on a tab navigator (routing.js getNavigateAction). */
const open = (state: TabState, name: string, params?: object) => act_(state, { type: 'NAVIGATE', payload: { name, params } });
/** router.replace to a tab: REPLACE, which expo-router's override (build/layouts/TabRouter.js) answers. */
const replaceWith = (state: TabState, name: string, params?: object) => act_(state, { type: 'REPLACE', payload: { name, params } });
const shown = (state: TabState): string => state.routes[state.index].name;
/** Android's Back pressed again and again: where each press lands, until the app closes (at most 8 presses). */
function backs(state: TabState): string[] {
    const landed: string[] = [];
    let at = state;
    for (let i = 0; i < 8; i++) {
        const next = tabRouter.getStateForAction(at, { type: 'GO_BACK' }, OPTIONS);
        if (!next) { landed.push(LEAVES); return landed; }
        landed.push(shown(next));
        at = next;
    }
    return landed;
}

/** What the member does, as the buttons do it (file:line of each), then where Back, pressed until the app closes, lands. */
const TAB_CASES: Array<{ does: string; steps: (s: TabState) => TabState; on: string; back: string[] }> = [
    { does: 'opens the app (Home)', steps: (s) => s, on: 'index', back: [LEAVES] },
    // A1: market.tsx "📡 Pulse ›" router.push('/pulse').
    { does: 'Market → "Pulse ›"', steps: (s) => open(open(s, 'market'), 'pulse'), on: 'pulse', back: ['market', 'index', LEAVES] },
    // A1: GlobalHeader's Settings icon router.push('/(tabs)/settings').
    { does: 'Home → header Settings', steps: (s) => open(s, 'settings'), on: 'settings', back: ['index', LEAVES] },
    { does: 'Map → header Settings', steps: (s) => open(open(s, 'map'), 'settings'), on: 'settings', back: ['map', 'index', LEAVES] },
    // A1: GlobalHeader's "Invite friends" router.push({ pathname: '/(tabs)/people', params: { view: 'invites' } }).
    { does: 'Market → header Invite friends', steps: (s) => open(open(s, 'market'), 'people', { view: 'invites' }), on: 'people', back: ['market', 'index', LEAVES] },
    // A1: Home's "See all Needs ›" router.navigate({ pathname: '/(tabs)/market', params: { filter: 'needs' } }).
    { does: 'Home → "See all Needs ›"', steps: (s) => open(s, 'market', { filter: 'needs' }), on: 'market', back: ['index', LEAVES] },
    // settings.tsx's Pulse row router.push('/pulse'): Back is Settings, then where Settings was opened from.
    { does: 'Home → Settings → its Pulse row', steps: (s) => open(open(s, 'settings'), 'pulse'), on: 'pulse', back: ['settings', 'index', LEAVES] },
    // Between the tabs in the bar: every step back, the way the member came, to Home, then out.
    { does: 'Home → Map → Chat (tabs in the bar)', steps: (s) => open(open(s, 'map'), 'chats'), on: 'chats', back: ['map', 'index', LEAVES] },
    { does: 'Home → Market → Map → Market (a tab twice)', steps: (s) => open(open(open(s, 'market'), 'map'), 'market'), on: 'market', back: ['map', 'market', 'index', LEAVES] },
    // With "history" (each tab once) this was ['ledger', LEAVES]: the app closed from Ledger.
    { does: 'Home → Ledger → Home (back to the first)', steps: (s) => open(open(s, 'ledger'), 'index'), on: 'index', back: ['ledger', 'index', LEAVES] },
    // people.tsx after an invite is redeemed: router.replace('/'). expo-router's REPLACE keeps People behind Home here, but Home
    // is still at the bottom: never an exit from People.
    { does: 'Home → People → invite redeemed (replace to Home)', steps: (s) => replaceWith(open(s, 'people'), 'index'), on: 'index', back: ['people', 'index', LEAVES] },
    // visitor-forum.tsx once the visitor is a member: router.replace to Chat's Forum.
    { does: 'Home → visitor Forum → now a member (replace to Chat)', steps: (s) => replaceWith(open(s, 'visitor-forum'), 'chats', { view: 'forum' }), on: 'chats', back: ['index', LEAVES] },
];

describe("Android's Back between the tabs (A1)", () => {
    it('reads the layout: a backBehavior on <Tabs>, and the tabs from the folder', () => {
        expect(BACK_BEHAVIOR).toBeTruthy();
        for (const name of ['index', 'market', 'map', 'chats', 'people', 'pulse', 'settings', 'projects', 'ledger']) expect(TAB_NAMES).toContain(name);
        // The hidden ones are the ones A1 is about: still hidden, still opened from a button.
        for (const name of ['people', 'pulse', 'settings']) expect(LAYOUT).toMatch(new RegExp(`name="${name}"[\\s\\S]{0,200}?href: null`));
    });

    it.each(TAB_CASES)('$does → Back lands on $back', ({ steps, on, back }) => {
        const state = steps(opened());
        expect(shown(state)).toBe(on);
        expect(backs(state)).toEqual(back);
    });

    it('closes the app only from Home: from every tab opened from Home, Back is Home first', () => {
        for (const name of TAB_NAMES.filter((n) => n !== 'index')) {
            expect([name, backs(open(opened(), name))]).toEqual([name, ['index', LEAVES]]);
        }
    });

    // Every way of going through three tabs from Home (tab buttons, header buttons, a link: all NAVIGATE): Back, pressed until
    // the app closes, retraces each step exactly and lands on Home last. "history" failed this (Home → Ledger → Home: the app
    // closed from Ledger); "none" failed it at the first step.
    it('every walk through three tabs: Back retraces each step and closes the app only from Home', () => {
        const wrong: string[] = [];
        let walks = 0;
        for (const a of TAB_NAMES) for (const b of TAB_NAMES) for (const c of TAB_NAMES) {
            const visited = ['index'];
            let state = opened();
            for (const name of [a, b, c]) {
                state = open(state, name);
                if (visited.at(-1) !== name) visited.push(name);
            }
            walks++;
            const expected = [...visited].reverse().slice(1).concat(LEAVES);
            const got = backs(state);
            if (JSON.stringify(got) !== JSON.stringify(expected)) wrong.push(`${visited.join(' → ')}: Back ${got.join(', ')}`);
        }
        expect(walks).toBe(TAB_NAMES.length ** 3);
        expect(wrong.slice(0, 5)).toEqual([]);
    });
});

// ─── 2. Pages drawn inside a screen ────────────────────────────────────────────────────────────────────────────────────

const SETTINGS = read('app/(tabs)/settings.tsx');
const CHATS = read('app/(tabs)/chats.tsx');
/**
 * Every page settings.tsx draws (`mode === '…'`), and the lists, which it draws by `settingsPart` (`at === '…'`; the admins' part
 * hides itself where `at !== '…'`). */
const SETTINGS_MODES = [...new Set(['menu', ...[...SETTINGS.matchAll(/\bmode === '([a-zA-Z]+)'/g)].map((m) => m[1])])].sort();
const SETTINGS_LISTS = [...new Set([...SETTINGS.matchAll(/^ {12}\{at === '([a-zA-Z]+)' && \($|\bat !== '([a-zA-Z]+)'/gm)].map((m) => m[1] ?? m[2]))].sort();
const ALL_MODES: SettingsMode[] = ['menu', 'profile', 'advanced', 'signOut', 'delete', 'notifications', 'diagnostics', 'protection', 'addWords', 'keyCode', 'chatMemory', 'copyProfile'];
/** Pages opened from the list itself, so Back is the list; the add-words form is opened from "Your way back in" ('protection'). */
const FROM_THE_LIST = ALL_MODES.filter((m) => m !== 'menu' && m !== 'signOut' && m !== 'addWords');
/** A page's own drawing in settings.tsx. */
const pageOf = (mode: SettingsMode): string => {
    const from = SETTINGS.indexOf(`{mode === '${mode}' && (`);
    expect(from, mode).toBeGreaterThan(-1);
    return SETTINGS.slice(from, SETTINGS.indexOf('\n            )}\n', from));
};

/** Back pressed until the page is the screen's first: each step's place, then 'navigator' (the tabs' Back takes over). */
function settingsBacks(place: SettingsPlace): string[] {
    const out: string[] = [];
    let at: SettingsPlace | null = place;
    for (let i = 0; i < 5 && at; i++) {
        at = settingsBack(at);
        out.push(at ? (at.mode === 'signOut' ? `signOut:${at.signOutStep}` : at.section && at.mode === 'menu' ? at.section : at.mode) : 'navigator');
    }
    return out;
}

describe("Android's Back on a page inside a screen (A2)", () => {
    it('knows every page Settings draws', () => {
        expect(SETTINGS_MODES).toEqual([...ALL_MODES].sort());
        // The screen's state is that type, so a new page is a type error until it is in the rule.
        expect(SETTINGS).toMatch(/useState<SettingsMode>\('menu'\)/);
        expect(SETTINGS).toMatch(/useState<SignOutStep>\('closed'\)/);
        expect(SETTINGS_LISTS).toEqual(['index', ...SETTINGS_SECTIONS].sort());
        expect(SETTINGS).toMatch(/useState<SettingsSection \| null>\(null\)/);
    });

    // One step at a time, the way the member came (SM10): a page, its section, the index, then the tabs.
    it.each(SETTINGS_SECTIONS.flatMap((section) => ALL_MODES.map((mode) => ({ section, mode }))))('Settings → $section → $mode: Back is the section, the index, then the tabs', ({ section, mode }) => {
        const backs = settingsBacks({ mode, signOutStep: signOutStepOn(mode, mode === 'delete' ? 'delete' : 'sheet'), section });
        expect(backs.slice(mode === 'menu' ? -2 : -3)).toEqual(mode === 'menu' ? ['menu', 'navigator'] : [section, 'menu', 'navigator']);
        // What is drawn on the way is each time another part, so each opens at its own place (utils/subpage-at-top).
        const parts: string[] = [];
        for (let at: SettingsPlace | null = { mode, signOutStep: 'closed', section }; at; at = settingsBack(at)) parts.push(settingsPart(at.mode, at.section ?? null));
        expect(new Set(parts).size).toBe(parts.length);
        expect(parts.at(-1)).toBe('index');
    });

    it("the ← Back over every page and section goes where Android's does, and is not over the index", () => {
        expect(SETTINGS).toMatch(/\{backStep && \(\s*<Pressable style=\{styles\.backTop\} onPress=\{goBack\}[^>]*testID="settings-back">[\s\S]{0,120}← Back/);
        expect(settingsBack({ mode: 'menu', signOutStep: 'closed', section: null })).toBeNull();
    });

    it.each(FROM_THE_LIST)('Settings → %s → Back is the list, then the tabs', (mode) => {
        expect(settingsBacks({ mode, signOutStep: 'closed' })).toEqual(['menu', 'navigator']);
    });

    // "Your way back in" and "My key code" (AS4): one page each, opened from their own row, back to Settings. The form for a phone
    // with no copy of the words is one step further in, so Back from it is "Your way back in" first.
    it('Settings → Your way back in → Add my 12 words → Back is Your way back in, then the list, then the tabs', () => {
        expect(settingsBacks({ mode: 'addWords', signOutStep: 'closed' })).toEqual(['protection', 'menu', 'navigator']);
        expect(SETTINGS).toContain("onAddWords={() => setMode('addWords')}");
        for (const [mode, row] of [['protection', 'settings-way-back'], ['keyCode', 'settings-my-key-code']] as const) {
            expect(SETTINGS).toMatch(new RegExp(`onPress=\\{\\(\\) => setMode\\('${mode}'\\)\\}[^>]{0,260}testID="${row}"`));
        }
        for (const mode of ['protection', 'addWords', 'keyCode'] as const) {
            expect(pageOf(mode), `${mode}: its own Back button goes where Android's does`).toMatch(/onPress=\{goBack\}[\s\S]{0,160}← Back/);
        }
    });

    // The sign-out sheet (AS2): Back closes the sheet, never the app; from the question behind its quiet link, the sheet first.
    it.each([
        { signOutStep: 'sheet' as const, back: ['menu', 'navigator'] },
        { signOutStep: 'question' as const, back: ['signOut:sheet', 'menu', 'navigator'] },
    ])('Settings → Sign out of this phone ($signOutStep) → Back is $back', ({ signOutStep, back }) => {
        expect(settingsBacks({ mode: 'signOut', signOutStep })).toEqual(back);
    });

    it('the sign-out sheet → Your way back in → Back is the sheet again, then the list', () => {
        const mode = 'protection';
        expect(settingsBacks({ mode, signOutStep: 'sheet' })).toEqual(['signOut:sheet', 'menu', 'navigator']);
        expect(settingsBacks({ mode: 'addWords', signOutStep: 'sheet' })).toEqual(['protection', 'signOut:sheet', 'menu', 'navigator']);
        // Its own Back button, too, goes where Android's does.
        const page = pageOf(mode);
        expect(page).toMatch(/onPress=\{goBack\}[\s\S]{0,160}← Back/);
        expect(page).not.toMatch(/setMode\('menu'\)/);
    });

    // The delete page (AS3) keeps itself open under "Your way back in", as the sheet does.
    it('the delete page → Your way back in → Back is the delete page again, then the list', () => {
        const mode = 'protection';
        expect(settingsBacks({ mode: 'addWords', signOutStep: 'delete' })).toEqual(['protection', 'delete', 'menu', 'navigator']);
        expect(settingsBacks({ mode, signOutStep: 'delete' })).toEqual(['delete', 'menu', 'navigator']);
        expect(settingsBack({ mode, signOutStep: 'delete' })).toEqual({ mode: 'delete', signOutStep: 'delete' });
        expect(settingsBacks({ mode: 'delete', signOutStep: 'delete' })).toEqual(['menu', 'navigator']);
        const from = SETTINGS.indexOf('const openDelete = () => {');
        expect(SETTINGS.slice(from, SETTINGS.indexOf('\n    };', from))).toContain("setSignOutStep('delete');");
    });

    it('the list closes the sheet: the next page opened from it goes back to the list', () => {
        expect(settingsBack({ mode: 'signOut', signOutStep: 'sheet' })).toEqual({ mode: 'menu', signOutStep: 'closed' });
        expect(SETTINGS).toMatch(/onClose=\{\(\) => \{ setMode\('menu'\); setSignOutStep\('closed'\); \}\}/);
        expect(settingsBack({ mode: 'menu', signOutStep: 'closed' })).toBeNull();
    });

    // Whatever page is reached with the sheet still up (deciding review of #3499): every page × every step. The sheet lasts only where it is drawn, on the page it opens and on that page's form; from any other, the list.
    it.each(ALL_MODES.flatMap((mode) => (['closed', 'sheet', 'question', 'delete'] as SignOutStep[]).map((step) => ({ mode, step }))))(
        'the way out at $step, then the page $mode: it is kept only where it leads',
        ({ mode, step }) => {
            const under = signOutStepOn(mode, step);
            // The sheet has a page of its own (signOut), and so has the delete; the page they open is the same, and so is its form.
            const leads = [step === 'delete' ? 'delete' : 'signOut', 'protection', 'addWords'];
            expect(under).toBe(leads.includes(mode) ? step : 'closed');
            if (!leads.includes(mode)) {
                expect(settingsBacks({ mode, signOutStep: under })).toEqual(mode === 'menu' ? ['navigator'] : ['menu', 'navigator']);
            }
            // The list always ends it: no page opened from the list goes back to a sheet.
            expect(signOutStepOn('menu', under)).toBe('closed');
        },
    );

    it('Settings runs that rule on every change of page', () => {
        const from = SETTINGS.indexOf("if (mode !== 'protection') { putWordsAway(); setWordsJustAdded(false); }");
        expect(SETTINGS.slice(from, SETTINGS.indexOf('}, [mode,', from))).toContain('setSignOutStep((step) => signOutStepOn(mode, step));');
    });

    // Chat, every place it can be in: the side, the pane, Messages' filter, and whether there are requests to draw. What the
    // screen draws there, in the order chats.tsx decides it: the Forum side; else Groups or People; else, under Messages,
    // Message requests if it was opened and there are requests to draw, else the chats. Back stays in the screen only where
    // Message requests is drawn: anywhere else the page isn't on screen, and a Back it kept would do nothing visible
    // (#3455 review: Message requests, then Groups, People or Forum from the switches above it, then Back did nothing once).
    const CHAT_PLACES: ChatPlace[] = (['chats', 'forum'] as const).flatMap((side) =>
        (['messages', 'groups', 'people'] as const).flatMap((talkView) =>
            (['all', 'requests'] as const).flatMap((filter) =>
                [true, false].map((requestsKept) => ({ side, talkView, filter, requestsKept })))));
    const chatDrawn = (p: ChatPlace): string =>
        p.side === 'forum' ? 'the Forum'
            : p.talkView === 'groups' ? 'Groups'
                : p.talkView === 'people' ? 'People'
                    : p.filter === 'requests' && p.requestsKept ? 'Message requests' : 'the chats';
    const chatBackTo = (p: ChatPlace): string => {
        const back = chatMessagesBack(p);
        return back === null ? 'the tabs' : back === 'all' ? 'the chats' : `?${back}`;
    };

    it('walks all 24 places Chat can be in', () => {
        expect(CHAT_PLACES).toHaveLength(24);
        expect(new Set(CHAT_PLACES.map((p) => JSON.stringify(p))).size).toBe(24);
        expect(CHAT_PLACES.filter((p) => chatDrawn(p) === 'Message requests')).toEqual([{ side: 'chats', talkView: 'messages', filter: 'requests', requestsKept: true }]);
    });

    it.each(CHAT_PLACES.map((p) => ({ ...p, drawn: chatDrawn(p) })))(
        'Chat on $side, $talkView, filter $filter, requests to draw $requestsKept: shows $drawn',
        ({ drawn, ...place }) => {
            expect(chatRequestsShown(place), drawn).toBe(drawn === 'Message requests');
            // Message requests → the chats, as its "Back to chats" row goes; anything else → the tabs (the screen keeps no Back).
            expect(chatBackTo(place), drawn).toBe(drawn === 'Message requests' ? 'the chats' : 'the tabs');
        },
    );

    it('both screens hand their rule to Android while they are in front', () => {
        expect(SETTINGS).toMatch(/settingsBack\(\{ mode, signOutStep, section \}\)/);
        expect(SETTINGS).toMatch(/useInScreenBack\(backStep \? /);
        // Chat hands Android its rule for the place it is in, and draws Message requests on the same test. On the real
        // screen: utils/__tests__/chat-frame-render.test.ts ("Android's Back in Chat").
        expect(CHATS).toMatch(/useInScreenBack\(messagesBack \? /);
    });
});

// The real hook, with Android's Back as React Native runs it: listeners asked newest first, the first to say true keeps it;
// none: the navigator's (here, a mark). useFocusEffect as the screen being in front or not.
const android = vi.hoisted(() => ({ listeners: [] as Array<() => boolean> }));
vi.mock('react-native', () => ({
    BackHandler: {
        addEventListener: (_: string, fn: () => boolean) => {
            android.listeners.push(fn);
            return { remove: () => { android.listeners = android.listeners.filter((l) => l !== fn); } };
        },
    },
}));
const Front = vi.hoisted(() => ({ ctx: null as any }));
vi.mock('expo-router', async () => {
    const React = await import('react');
    Front.ctx = React.createContext(true);
    return {
        useFocusEffect: (effect: () => undefined | (() => void)) => {
            const inFront = React.useContext(Front.ctx);
            React.useEffect(() => (inFront ? effect() : undefined), [inFront, effect]);
        },
    };
});
const pressBack = (): string => {
    for (const l of [...android.listeners].reverse()) if (l()) return 'kept by the page';
    return 'the navigator';
};

describe('useInScreenBack', () => {
    let root: Root | null = null;
    afterEach(() => { act(() => root?.unmount()); root = null; android.listeners = []; });
    const presses: string[] = [];
    function Page({ open }: { open: boolean }) {
        useInScreenBack(open ? () => presses.push('page back') : null);
        return null;
    }
    const draw = (open: boolean, inFront: boolean) => act(() => {
        root ??= createRoot(document.createElement('div'));
        root.render(h(Front.ctx.Provider, { value: inFront }, h(Page, { open })) as unknown as Parameters<Root['render']>[0]);
    });

    it.each([
        { open: true, inFront: true, back: 'kept by the page', calls: 1 },
        { open: false, inFront: true, back: 'the navigator', calls: 0 },
        // A tab stays drawn under another tab or a screen opened over it: its page must not answer Back there.
        { open: true, inFront: false, back: 'the navigator', calls: 0 },
    ])('page open $open, screen in front $inFront → Back is $back', ({ open, inFront, back, calls }) => {
        presses.length = 0;
        draw(open, inFront);
        expect(pressBack()).toBe(back);
        expect(presses.length).toBe(calls);
    });

    it('lets go when the page closes or the screen goes behind another', () => {
        draw(true, true);
        expect(android.listeners.length).toBe(1);
        draw(false, true);
        expect(android.listeners.length).toBe(0);
        draw(true, true);
        draw(true, false);
        expect(android.listeners.length).toBe(0);
    });

    it('is asked before the navigator: a listener added earlier (the navigator\'s) is not reached', () => {
        let navigator = 0;
        android.listeners.push(() => { navigator++; return true; });
        draw(true, true);
        presses.length = 0;
        pressBack();
        expect([presses.length, navigator]).toEqual([1, 0]);
    });
});

// ─── 3. Sheets ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A component that hands its caller's props to a Modal: its own <Modal {...props}> is checked at its callers instead. */
const PASS_THROUGH: Record<string, string> = {
    'components/LightBarModal.tsx': "its props type requires onRequestClose (Required<Pick<ModalProps, 'onRequestClose'>>); every <LightBarModal> is checked below",
};
/** `<file> visible={…}` → why Back waits while this one shows (its handler does nothing on purpose). */
const BACK_WAITS: Record<string, string> = {
    'app/(tabs)/settings.tsx visible={resyncModalVisible}': 'Rebuilding Database: closes itself when the rebuild ends, and asks the member not to close the app',
};
const MODAL_TAGS = new Set(['Modal', 'LightBarModal']);

function phoneFiles(dir: string, out: string[] = []): string[] {
    for (const e of fs.readdirSync(path.join(NATIVE, dir), { withFileTypes: true })) {
        if (e.name === 'node_modules' || e.name === '__tests__' || e.name.startsWith('.')) continue;
        const rel = path.join(dir, e.name);
        if (e.isDirectory()) phoneFiles(rel, out);
        else if (/\.tsx$/.test(e.name)) out.push(rel);
    }
    return out;
}
type Found = { where: string; tag: string; key: string; problem: string | null };
function modalsIn(rel: string): Found[] {
    const src = read(rel);
    if (!/Modal/.test(src)) return [];
    const file = ts.createSourceFile(rel, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const found: Found[] = [];
    const visit = (node: ts.Node) => {
        // A Modal imported under another name would slip past the tag check.
        if (ts.isImportSpecifier(node) && (node.propertyName ?? node.name).text === 'Modal' && node.name.text !== 'Modal') {
            found.push({ where: rel, tag: node.name.text, key: '', problem: `imports Modal as ${node.name.text}` });
        }
        if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && MODAL_TAGS.has(node.tagName.getText(file))) {
            const attrs = node.attributes.properties;
            const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
            const visible = attrs.find((a): a is ts.JsxAttribute => ts.isJsxAttribute(a) && a.name.getText(file) === 'visible');
            const key = `${rel} ${visible ? visible.getText(file) : 'visible'}`;
            const close = attrs.find((a): a is ts.JsxAttribute => ts.isJsxAttribute(a) && a.name.getText(file) === 'onRequestClose');
            const spread = attrs.some((a) => ts.isJsxSpreadAttribute(a));
            let problem: string | null = null;
            if (!close) {
                problem = spread && PASS_THROUGH[rel] ? null : 'no onRequestClose: Back does nothing while it shows';
            } else {
                const init = close.initializer;
                const expr = init && ts.isJsxExpression(init) ? init.expression : undefined;
                const empty = !!expr && (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)) && ts.isBlock(expr.body) && expr.body.statements.length === 0;
                if (!expr) problem = 'onRequestClose with no handler';
                else if (empty && !BACK_WAITS[key]) problem = `an onRequestClose that does nothing, not in BACK_WAITS (${key})`;
            }
            found.push({ where: `${rel}:${line}`, tag: node.tagName.getText(file), key, problem });
        }
        ts.forEachChild(node, visit);
    };
    visit(file);
    return found;
}
const ALL_MODALS = ['app', 'components', 'tools', 'utils'].filter((d) => fs.existsSync(path.join(NATIVE, d))).flatMap((d) => phoneFiles(d)).flatMap(modalsIn);

describe("Android's Back on a sheet (A3): every phone <Modal> has onRequestClose", () => {
    it('finds the Modals (a scan that finds none proves nothing)', () => {
        expect(ALL_MODALS.filter((m) => m.tag === 'Modal').length).toBeGreaterThan(60);
        expect(ALL_MODALS.filter((m) => m.tag === 'LightBarModal').length).toBeGreaterThan(5);
    });

    // The six the walk found (its seventh, CreateGroupModal.tsx:13, is a comment; that sheet already had one).
    it.each([
        'components/MarketMoreSheet.tsx',
        'components/MyDealsSheet.tsx',
        'components/CategoryPickerSheet.tsx',
        'components/ReviewModal.tsx',
        'app/(tabs)/settings.tsx',
        'components/CreateGroupModal.tsx',
    ])('%s: each of its Modals answers Back', (rel) => {
        const here = ALL_MODALS.filter((m) => m.where.startsWith(`${rel}:`));
        expect(here.length).toBeGreaterThan(0);
        expect(here.filter((m) => m.problem)).toEqual([]);
    });

    // New Post's chooser and category tiles are sheets drawn in the screen, not Modals (components/ScreenSheet.tsx): Back
    // reaches them through the screen's own listener. map-words-render.test.ts presses it ("New Post: one screen, two steps").
    it('New Post\'s own sheets answer Back through useInScreenBack', () => {
        expect(read('components/ScreenSheet.tsx')).toContain('useInScreenBack(onClose);');
        expect(ALL_MODALS.filter((m) => m.where.startsWith('app/new-listing.tsx:'))).toEqual([]);
    });

    it('none anywhere in the phone app ignores Back', () => {
        expect(ALL_MODALS.filter((m) => m.problem).map((m) => `${m.where}: ${m.problem}`)).toEqual([]);
    });

    it('the exceptions are still there and still need to be', () => {
        for (const key of Object.keys(BACK_WAITS)) expect(ALL_MODALS.some((m) => m.key === key)).toBe(true);
        expect(read('components/LightBarModal.tsx')).toMatch(/Required<Pick<ModalProps, 'onRequestClose'>>/);
    });
});

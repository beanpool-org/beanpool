/**
 * The app's two navigators as the phone nests them, run for real under vitest: the root Stack (React Navigation's StackRouter under
 * expo-router's own override) with the tabs inside it (its TabRouter under expo-router's, with app/(tabs)/_layout.tsx's
 * backBehavior), both built by React Navigation's own `useNavigationBuilder` in its own container, and moved by expo-router's own
 * push, navigate, replace, dismissTo and dismissAll (tools/__tests__/real-router.ts `loadExpoRouter`). So a test can press a real
 * screen's button and read what is LEFT in the root Stack, which tab shows, and what that tab was handed.
 *
 * stack-sim.ts and real-router.ts hold a flat stack: a tab inside `(tabs)` is no navigator there, so neither can tell a tab
 * switched from a second set of tabs, nor what a tab already mounted reads.
 *
 * What it can't show is the drawing. `inASheet` is React Navigation's own rule for what iOS draws inside a pop-up sheet
 * (native-stack getModalRouteKeys), over the presentations app/_layout.tsx gives its screens.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createElement, createRef, useEffect, useSyncExternalStore, type ComponentType, type ReactElement } from 'react';
import { BaseNavigationContainer, createNavigatorFactory, useNavigationBuilder, type NavigationContainerRef } from '@react-navigation/core';
import { StackRouter, TabRouter } from '@react-navigation/routers';
import { tabRouterOverride } from 'expo-router/build/layouts/TabRouter';
import { loadExpoRouter } from '../../tools/__tests__/real-router';

const APP = path.resolve(__dirname, '../../app');
const read = (rel: string) => fs.readFileSync(path.join(APP, rel), 'utf8');

const SHEETS = /presentation: '(modal|transparentModal)'/;
/** The root Stack's screens that open as a sheet, read from app/_layout.tsx (`sheetOptions`, or a presentation of their own). */
const presentationOf = new Map([...read('_layout.tsx').matchAll(/<Stack\.Screen name="([^"]+)" options=\{([^\n]*)\} \/>/g)].flatMap(([, name, options]) => {
    if (/^sheetOptions$/.test(options)) return [[name, 'modal'] as const];
    const own = SHEETS.exec(options)?.[1];
    return own ? [[name, own] as const] : [];
}));

export interface NavRoute { key: string; name: string; params?: Record<string, any>; state?: NavState }
export interface NavState { key: string; type: string; index: number; routes: NavRoute[]; routeNames: string[] }

/** `start`: the paths open at first, the lowest first, each as expo-router reads it. `screens`: what a screen draws, by its file. */
export function createRealNavigator(start: string[], screens: Record<string, ComponentType> = {}) {
    const { store, fromRouter, config, stateFor } = loadExpoRouter({
        './withLayoutContext': { withLayoutContext: () => ({}) },
        '../fork/native-stack/createNativeStackNavigator': { createNativeStackNavigator: () => ({}) },
        '../link/preview/LinkPreviewContext': {}, './stack-utils': {}, '../utils/children': {}, '../views/Protected': {},
        // Only asked of a screen pushed over itself; as the real one names a route with no id in its path.
        '../useScreens': { getSingularId: (name: string) => name },
    });
    const { stackRouterOverride } = fromRouter('layouts/StackClient.js');
    const root = (config.screens as any).__root.screens as Record<string, any>;
    const backBehavior = /<Tabs\s+backBehavior="([a-zA-Z]+)"/.exec(read('(tabs)/_layout.tsx'))![1];

    const navigatorOf = (router: any, override: any, extra: object) => createNavigatorFactory(({ children }: any) => {
        const { state, descriptors, NavigationContent } = useNavigationBuilder(router, { children, UNSTABLE_router: override, ...extra } as any) as any;
        return createElement(NavigationContent, null, ...state.routes.map((route: NavRoute, i: number) => createElement(
            'div', { key: route.key, 'data-screen': route.name, 'data-top': String(i === state.index) }, descriptors[route.key].render())));
    })() as any;
    const Nothing = () => null;
    const screensOf = (Nav: any, names: string[], at: string) => names.map((name) => createElement(Nav.Screen, { key: name, name, component: screens[at + name] ?? Nothing }));
    const Tabs = navigatorOf(TabRouter, tabRouterOverride, { backBehavior });
    const tabNames = Object.keys(root['(tabs)'].screens);
    // Home first, where the app opens (app/(tabs)/_layout.tsx).
    tabNames.sort((a, b) => Number(b === 'index') - Number(a === 'index'));
    const TabsScreen = () => createElement(Tabs.Navigator, null, ...screensOf(Tabs, tabNames, '(tabs)/'));
    const Stack = navigatorOf(StackRouter, stackRouterOverride, {});
    const RootLayout = () => createElement(Stack.Navigator, null, ...Object.keys(root).map((name) => createElement(Stack.Screen, { key: name, name, component: name === '(tabs)' ? TabsScreen : screens[name] ?? Nothing })));
    const Slot = navigatorOf(StackRouter, stackRouterOverride, {});

    const ref = createRef<NavigationContainerRef<any>>();
    const routing = fromRouter('global-state/routing.js');
    Object.assign(store, {
        navigationRef: { get current() { return ref.current; }, isReady: () => ref.current?.isReady() ?? false },
        linking: { getStateFromPath: stateFor, config },
        redirects: [],
        getRouteInfo: () => ({ segments: [], pathname: '/', params: {}, unstable_globalHref: '/' }),
    });
    Object.defineProperty(store, 'state', { get: () => ref.current?.getRootState() });
    const initialState = { routes: [{ name: '__root', state: { routes: start.map((href) => stateFor(href).routes[0].state.routes[0]) } }] };

    // As the app's container runs what a press queued (imperative-api.js useImperativeApiEmitter): in an effect, all of it at once.
    function Queue() {
        const events = useSyncExternalStore(routing.routingQueue.subscribe, routing.routingQueue.snapshot);
        useEffect(() => { routing.routingQueue.run(ref); }, [events]);
        return null;
    }
    const stack = (): NavState => (ref.current!.getRootState() as any).routes[0].state;
    const tabs = (): NavState => stack().routes.filter((r) => r.name === '(tabs)').at(-1)!.state!;
    return {
        element: createElement(BaseNavigationContainer, { ref, initialState } as any,
            createElement(Queue), createElement(Slot.Navigator, null, createElement(Slot.Screen, { name: '__root', component: RootLayout }))) as ReactElement,
        /** What the app imports as `router` from expo-router: its real functions. */
        router: {
            push: routing.push, navigate: routing.navigate, replace: routing.replace, back: routing.goBack, dismiss: routing.dismiss, dismissTo: routing.dismissTo,
            dismissAll: routing.dismissAll, canDismiss: routing.canDismiss, canGoBack: routing.canGoBack, setParams: routing.setParams,
        },
        /** What `useNavigationContainerRef()` gives the root layout. */
        containerRef: { get current() { return ref.current; }, getRootState: () => ref.current?.getRootState(), isReady: () => ref.current?.isReady() ?? false },
        config, stateFor,
        /** The root Stack's screens, the lowest first. */
        names: () => stack().routes.map((r) => r.name),
        /** The tab the topmost tabs show, and what it was handed. */
        tab: () => { const s = tabs(); return { name: s.routes[s.index].name, params: s.routes[s.index].params }; },
        tabsKey: () => stack().routes.find((r) => r.name === '(tabs)')?.key,
        /** The root Stack's screens iOS draws inside a pop-up sheet, by React Navigation's own rule. */
        inASheet: () => {
            const descriptors = Object.fromEntries(stack().routes.map((r) => [r.key, { options: { presentation: presentationOf.get(r.name) } }]));
            const keys = getModalRouteKeys(stack().routes, descriptors);
            // The Stack's first screen is what everything else is drawn over, whatever it asks for.
            return stack().routes.filter((r, i) => i > 0 && keys.includes(r.key)).map((r) => r.name);
        },
    };
}

/** node_modules/@react-navigation/native-stack/lib/module/utils/getModalRoutesKeys.js, run as it is (the package's index needs a device). */
const getModalRouteKeys = (() => {
    const file = path.resolve(__dirname, '../../../../node_modules/@react-navigation/native-stack/lib/module/utils/getModalRoutesKeys.js');
    const src = fs.readFileSync(file, 'utf8').replace('export const getModalRouteKeys =', 'return');
    return new Function(src)() as (routes: NavRoute[], descriptors: Record<string, { options: { presentation?: string } }>) => string[];
})();

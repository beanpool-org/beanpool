#!/usr/bin/env node
/* global process, console, document, location, window */
/**
 * (FO3, scratch/fable-design/DESIGN-credit-unlock-offer-fable.md §2.5–§2.8) Credit someone gave you, on the phone, at 320dp
 * wide with the text at 1.3×, light and dark: node apps/native/e2e/gift-card-320.mjs --shots <dir>
 *
 * Views: `card` (Home's card: Marty gave 100 Beans, three ideas, More ideas and Not now), `long` (the longest headline: two
 * people and the community, 1,100 Beans), `community` (only the community gave: the bean), `band` (after Not now: one line),
 * `thanks` (Home's thank-you after the first Offer), `spend` (the spending sheet from the node's GIFT_WAITING refusal),
 * `need` (the Need door with no gift, OFFER_FIRST), `thanks-sheet` (the composer's thank-you right after Post), `ideas` (the
 * ideas sheet: Marty's sentence, five ideas, Something else, "Not sure? Ask Marty ›").
 *
 * The app's own GiftHomeCard, GiftSpendSheetView, GiftThanksSheetView and StarterOffersSheet, with every word from core
 * (giftCard, giftSpendSheet, giftIdeasSheet), through react-native-web in headless Chromium (as community-welcome-320.mjs).
 * The giver's photo is a stand-in disc here (MemberAvatar draws the real one). Checks: no sideways scroll, text inside 320dp,
 * every button at least 48dp; for `card`, the first idea ends inside the first screen (569 less the header, tabs and top gap).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const NATIVE = path.resolve(HERE, '..');
const ROOT = path.resolve(NATIVE, '../..');
const SCALE = 1.3;
const WIDTH = 320;
const HEIGHT = 569;
/** Home's header, the tab bar and the list's top gap (the Yoga test's figures, utils/__tests__/gift-card-320-render.test.ts). */
const FIRST_SCREEN = HEIGHT - 89 - 56 - 8;
const shotsAt = process.argv.indexOf('--shots');
const SHOTS = shotsAt > 0 ? path.resolve(process.argv[shotsAt + 1]) : null;

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gift-card-'));

const STUBS = {
    'react-native': `
        import React from 'react';
        import * as RNW from 'react-native-web';
        export * from 'react-native-web';
        const scaled = (style) => {
            const f = RNW.StyleSheet.flatten(style) || {};
            const o = { ...f, fontSize: (f.fontSize ?? 14) * ${SCALE} };
            if (typeof f.lineHeight === 'number') o.lineHeight = f.lineHeight * ${SCALE};
            return o;
        };
        export const Text = React.forwardRef((p, ref) => React.createElement(RNW.Text, { ...p, ref, style: scaled(p.style) }));
        export const Platform = { ...RNW.Platform, OS: 'android', select: (o) => o['android'] ?? o.default };
        export default { ...RNW, Text, Platform };
    `,
    'react-native-safe-area-context': `export const useSafeAreaInsets = () => ({ top: 24, bottom: 0, left: 0, right: 0 });`,
    '@expo/vector-icons': `
        import React from 'react';
        const GLYPHS = { 'chevron-right': '›', close: '×' };
        export const MaterialCommunityIcons = ({ name, size, color }) => React.createElement('span', { 'aria-hidden': true, style: { color, fontSize: size, fontWeight: 900, lineHeight: size + 'px' } }, GLYPHS[name] || '•');
    `,
    'expo-router': `export const router = { push() {}, navigate() {} };`,
    // A stand-in for the giver's photo: MemberAvatar's own picture needs the phone's images.
    './MemberAvatar': `
        import React from 'react';
        import { View, Text } from 'react-native-web';
        export const MemberAvatar = ({ size = 40, callsign }) => React.createElement(View, { style: { width: size, height: size, borderRadius: size / 2, backgroundColor: '#c8a26a', alignItems: 'center', justifyContent: 'center' } },
            React.createElement(Text, { style: { color: '#fff', fontWeight: '800', fontSize: Math.round(size * 0.4) } }, (callsign || '?').slice(0, 1)));
    `,
    '../utils/db': `export const getMemberProfile = async () => null; export const createConversationApi = async () => ({ id: 'c' });`,
    '../utils/starter-offers': `export const readPricingGuide = async () => null;`,
    '../utils/node-post': `export const anchorUrl = async () => null;`,
    '../utils/nodes': `export const getSavedNodes = async () => [];`,
    '../tools/doors': `export const openStarterOffer = async () => true;`,
    '../../utils/arrange-drag': `export const ARRANGE_HOLD_MS = 400;`,
};

const entry = path.join(work, 'entry.tsx');
fs.writeFileSync(entry, `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { View, ScrollView } from 'react-native';
import { GIFT_NOT_NOW_KEY, giftCard, giftIdeasSheet, giftSpendSheet } from '@beanpool/core';
import { lightColors, darkColors } from ${JSON.stringify(path.join(NATIVE, 'constants/colors'))};
import { GiftHomeCard } from ${JSON.stringify(path.join(NATIVE, 'components/home/GiftHomeCard'))};
import { GiftSpendSheetView, GiftThanksSheetView } from ${JSON.stringify(path.join(NATIVE, 'components/GiftSheets'))};
import { StarterOffersSheet } from ${JSON.stringify(path.join(NATIVE, 'components/home/StarterOffersSheet'))};

const q = new URLSearchParams(location.search);
const colors = q.get('scheme') === 'dark' ? darkColors : lightColors;
const view = q.get('view');
const noop = () => {};
const MARTY = { pubkey: 'ab'.repeat(32), name: 'Marty' };
const WAITING = { state: 'waiting', amount_c: 10000, from: [MARTY], community: false, latestAt: '2026-12-01T09:00:00.000Z' };
const LONG = {
    state: 'waiting', amount_c: 110000, community: true, latestAt: '2026-12-01T09:00:00.000Z',
    from: [{ pubkey: 'cd'.repeat(32), name: 'Alexandria Montgomery' }, { pubkey: 'ef'.repeat(32), name: 'Bartholomew Fitzgerald' }],
};
const ONLY_COMMUNITY = { state: 'waiting', amount_c: 5000, from: [], community: true, latestAt: '2026-12-01T09:00:00.000Z' };
const OPENED = { amount_c: 10000, from: [MARTY], community: false };
const card = (gift, extra = {}) => giftCard({ gift, community: 'Riverside', me: 'Sam', beans: true, ...extra });
const home = (c) => <GiftHomeCard card={c} colors={colors} onRow={noop} onMoreIdeas={noop} onPutAway={noop} onExpand={noop} onSeeOffer={noop} />;
const REFUSAL = Object.assign(new Error("GIFT_WAITING: Your 100 Beans from Marty are waiting. Share one thing you could offer, and they're yours to use."), {
    code: 'GIFT_WAITING', gift: { held_c: 10000, open: false, from: [MARTY], community: false },
});
const NEED = Object.assign(new Error('Share one thing you could offer first. Then ask for anything.'), { code: 'OFFER_FIRST' });
const body = view === 'long' ? home(card(LONG))
    : view === 'community' ? home(card(ONLY_COMMUNITY))
    : view === 'band' ? home(card(WAITING, { dismissed: { [GIFT_NOT_NOW_KEY]: '2026-12-02T09:00:00.000Z' } }))
    : view === 'thanks' ? home(card(null, { opened: OPENED }))
    : view === 'spend' ? <GiftSpendSheetView sheet={giftSpendSheet(REFUSAL, 'Riverside')} colors={colors} onPost={noop} onClose={noop} />
    : view === 'need' ? <GiftSpendSheetView sheet={giftSpendSheet(NEED, 'Riverside')} colors={colors} onPost={noop} onClose={noop} />
    : view === 'thanks-sheet' ? <GiftThanksSheetView card={card(null, { opened: OPENED })} colors={colors} onSee={noop} onDone={noop} />
    : view === 'ideas' ? <StarterOffersSheet visible sheet={giftIdeasSheet({ beans: true, gift: WAITING })} colors={colors} onPick={noop} onOther={noop} onAsk={noop} onClose={noop} />
    : home(card(WAITING));
createRoot(document.getElementById('root')).render(
    <View style={{ minHeight: '100vh', backgroundColor: colors.surface.page }}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 8 }}>
            <View testID="shot-list">{body}</View>
        </ScrollView>
    </View>,
);
`);

const result = await build({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    write: false,
    jsx: 'automatic',
    loader: { '.js': 'jsx', '.png': 'empty', '.ttf': 'empty', '.webp': 'empty', '.jpg': 'empty', '.gif': 'empty', '.svg': 'empty', '.otf': 'empty' },
    resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.mjs', '.json'],
    nodePaths: [path.join(ROOT, 'node_modules'), path.join(NATIVE, 'node_modules')],
    define: { 'process.env.NODE_ENV': '"production"', __DEV__: 'false', 'process.env.EXPO_OS': '"web"' },
    banner: { js: 'globalThis.process = globalThis.process || { env: {} }; globalThis.global = globalThis;' },
    logLevel: 'error',
    plugins: [{
        name: 'stubs',
        setup(b) {
            b.onResolve({ filter: /.*/ }, (args) => (args.namespace !== 'stub' && STUBS[args.path] ? { path: args.path, namespace: 'stub' } : undefined));
            b.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({ contents: STUBS[args.path], loader: 'jsx', resolveDir: NATIVE }));
        },
    }],
});

const bundle = result.outputFiles[0].text;
const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=${WIDTH}">
<script>window.process = window.process || { env: {} }; window.global = window;</script>
<style>html,body,#root{margin:0;height:100%} body{font-family:sans-serif}</style></head>
<body><div id="root"></div><script type="module" src="/app.js"></script></body></html>`;

const server = http.createServer((req, res) => {
    if (req.url === '/app.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); res.end(bundle); return; }
    res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(html);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const VIEWS = ['card', 'long', 'community', 'band', 'thanks', 'spend', 'need', 'thanks-sheet', 'ideas'];
const SHEETS = { spend: 'gift-spend-sheet', need: 'gift-spend-sheet', 'thanks-sheet': 'gift-thanks-sheet', ideas: 'starter-offers-sheet' };
const browser = await chromium.launch();
const problems = [];
try {
    const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 2 });
    await context.route('**/*', (route) => (route.request().url().startsWith(base) ? route.continue() : route.abort()));
    const page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`page error: ${e}`));
    for (const view of VIEWS) {
        for (const scheme of ['light', 'dark']) {
            const label = `gift-${view}-${scheme}`;
            await page.goto(`${base}/?scheme=${scheme}&view=${view}`);
            await page.getByTestId(SHEETS[view] ?? 'home-gift').first().waitFor({ timeout: 8000 }).catch((e) => { console.log(problems.join('\n')); throw e; });
            await page.waitForTimeout(400);
            const found = await page.evaluate(({ WIDTH, FIRST_SCREEN, view }) => {
                const out = [];
                if (document.scrollingElement.scrollWidth > WIDTH) out.push(`the page scrolls sideways (${document.scrollingElement.scrollWidth}px)`);
                for (const el of document.querySelectorAll('div[dir], span')) {
                    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
                    const r = el.getBoundingClientRect();
                    if (r.width === 0 || r.height === 0) continue;
                    if (r.right > WIDTH + 0.5 || r.left < -0.5) out.push(`"${el.textContent.trim().slice(0, 40)}" runs past the edge (${Math.round(r.left)}-${Math.round(r.right)})`);
                }
                for (const b of document.querySelectorAll('[role="button"]')) {
                    const id = b.getAttribute('data-testid') || b.textContent.trim().slice(0, 30);
                    if (/-scrim$/.test(id)) continue;
                    const h = b.getBoundingClientRect().height;
                    if (h > 0 && h < 47.5) out.push(`${id} is ${Math.round(h)}dp tall`);
                }
                if (view === 'card' || view === 'long') {
                    const first = document.querySelector('[data-testid^="home-gift-idea-"]');
                    if (!first) out.push('no idea row drawn');
                    else if (first.getBoundingClientRect().bottom > FIRST_SCREEN) out.push(`the first idea ends at ${Math.round(first.getBoundingClientRect().bottom)}dp, past ${FIRST_SCREEN}`);
                }
                return out;
            }, { WIDTH, FIRST_SCREEN, view });
            for (const p of found) problems.push(`${label}: ${p}`);
            if (SHOTS) {
                fs.mkdirSync(SHOTS, { recursive: true });
                await page.screenshot({ path: path.join(SHOTS, `${label}.png`), fullPage: !SHEETS[view] });
            }
            console.log(`${found.length ? 'x' : 'ok'} ${label}${found.length ? `; ${found.length} problem(s)` : ''}`);
        }
    }
} finally {
    await browser.close();
    server.close();
    fs.rmSync(work, { recursive: true, force: true });
}

if (problems.length) {
    console.log(problems.map((p) => `  x ${p}`).join('\n'));
    process.exit(1);
}

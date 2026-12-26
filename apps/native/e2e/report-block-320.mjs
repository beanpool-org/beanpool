#!/usr/bin/env node
/* global process, console, document */
/**
 * The Report and Block sheet on the phone (components/ReportBlockSheet.tsx; DESIGN-web-phone-parity-2612-fable.md §2.3, slice
 * R1) at the floor (320dp wide, 569dp tall, phone text at 1.3x), in Light, Classic and Dark: the app's own sheet through
 * react-native-web in headless Chromium, the node and the block list stubbed. A stand-in for the phone, not the phone:
 * Android's fonts and line breaking differ, and there is no keyboard.
 *
 * Checks, per look and case: no sideways scroll; every button at least 40dp tall (the reason chips) or 44dp (the rest) and
 * inside the 320dp edge; Cancel and the main button on the screen whatever the sheet holds. Screenshots with --shots <dir>.
 *
 *   node apps/native/e2e/report-block-320.mjs [--shots <dir>]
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
const shotsAt = process.argv.indexOf('--shots');
const SHOTS = shotsAt > 0 ? path.resolve(process.argv[shotsAt + 1]) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'report-block-320-'));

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
        export const TextInput = React.forwardRef((p, ref) => React.createElement(RNW.TextInput, { ...p, ref, style: scaled(p.style) }));
        export const Platform = { ...RNW.Platform, OS: 'android', select: (o) => o['android'] ?? o.default };
        export const Alert = { alert() {} };
        export default { ...RNW, Text, TextInput, Platform, Alert };
    `,
};

const MORE_STUBS = {
    db: "export const reportAbuse = async () => { if (new URLSearchParams(location.search).get('case') === 'report-failed') throw new Error('You have sent a lot of reports recently. Please try again in an hour.'); return { success: true }; };",
    blocklist: "export const blockAndReport = async (_t, r) => ({ made: true, report: r ? 'waiting' : 'none' }); export const isUserBlocked = async () => true;",
    'members-lookup': "export const memberSeesReports = async () => { const s = new URLSearchParams(location.search).get('sees'); return s === null ? null : s === '1'; };",
    haptics: 'export const hapticTick = () => {};',
    keyboard: 'export const useKeyboardState = (pick) => pick({ height: 0, isVisible: false });',
    'safe-area': 'export const useSafeAreaInsets = () => ({ top: 24, bottom: 0, left: 0, right: 0 });',
    icons: "import React from 'react'; export const MaterialCommunityIcons = ({ name, size, color }) => React.createElement('div', { style: { width: size, height: size, flexShrink: 0, boxSizing: 'border-box', borderRadius: 4, border: '2px solid ' + color, background: name === 'checkbox-marked' ? color : 'none' } });",
};
const STUBBED = [[/utils\/db$|^\.\/db$/, 'db'], [/\/blocklist$/, 'blocklist'], [/members-lookup$/, 'members-lookup'], [/utils\/haptics$/, 'haptics'],
    [/^react-native-keyboard-controller$/, 'keyboard'], [/^react-native-safe-area-context$/, 'safe-area'], [/^@expo\/vector-icons$/, 'icons']];

const entry = path.join(work, 'entry.tsx');
fs.writeFileSync(entry, `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { View } from 'react-native';
import { COLOUR_SETS } from ${JSON.stringify(path.join(NATIVE, 'constants/colors'))};
import { ReportBlockSheet } from ${JSON.stringify(path.join(NATIVE, 'components/ReportBlockSheet'))};

const q = new URLSearchParams(location.search);
const colors = COLOUR_SETS[q.get('set') || 'light'];
const noop = () => {};
createRoot(document.getElementById('root')).render(
    <View style={{ backgroundColor: colors.surface.app, minHeight: ${HEIGHT} }}>
        <ReportBlockSheet open={q.get('view')} target={'5'.repeat(64)} name={q.get('name')} me={'1'.repeat(64)} onClose={noop} onBlocked={noop} onUnblock={noop} />
    </View>
);
`);

const result = await build({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    write: false,
    jsx: 'automatic',
    loader: { '.js': 'jsx', '.png': 'empty', '.ttf': 'empty' },
    resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.mjs', '.json'],
    nodePaths: [path.join(ROOT, 'node_modules'), path.join(NATIVE, 'node_modules')],
    define: { 'process.env.NODE_ENV': '"production"', __DEV__: 'false', 'process.env.EXPO_OS': '"web"' },
    banner: { js: 'globalThis.process = globalThis.process || { env: {} }; globalThis.global = globalThis;' },
    logLevel: 'error',
    plugins: [{
        name: 'stubs',
        setup(b) {
            b.onResolve({ filter: /.*/ }, (args) => {
                if (args.namespace === 'stub') return undefined;
                if (STUBS[args.path]) return { path: args.path, namespace: 'stub' };
                const stub = STUBBED.find(([at]) => at.test(args.path));
                if (stub) return { path: stub[1], namespace: 'stub' };
                if (/ThemeContext$/.test(args.path)) return { path: 'theme', namespace: 'stub' };
                return undefined;
            });
            b.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => {
                if (args.path === 'theme') {
                    return { loader: 'jsx', resolveDir: NATIVE, contents: `
                        import { COLOUR_SETS } from ${JSON.stringify(path.join(NATIVE, 'constants/colors'))};
                        const set = new URLSearchParams(location.search).get('set') || 'light';
                        export const useTheme = () => ({ colors: COLOUR_SETS[set], theme: set === 'light' ? 'light' : 'dark' });
                        export const useStyles = (make) => make(useTheme());
                    ` };
                }
                return { contents: MORE_STUBS[args.path] ?? STUBS[args.path], loader: 'jsx', resolveDir: NATIVE };
            });
        },
    }],
});

const bundle = result.outputFiles[0].text;
const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=${WIDTH}">
<script>window.process = window.process || { env: {} }; window.global = window;</script>
<style>html,body,#root{margin:0} body{font-family:sans-serif}</style></head>
<body><div id="root"></div><script type="module" src="/app.js"></script></body></html>`;

const server = http.createServer((req, res) => {
    if (req.url === '/app.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); res.end(bundle); return; }
    res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(html);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

// [case, the view it opens on, the name, whether they can read reports, what to tap first]
const LONG = 'Alexandria-Rosemary Featherstonehaugh';
const CASES = [
    ['menu', 'menu', 'Sam', null, []],
    ['menu-long-name', 'menu', LONG, null, []],
    ['block', 'block', 'Sam', null, []],
    ['block-also-report', 'block', LONG, '1', ['also', 'Child safety']],
    ['block-done-waiting', 'block', 'Sam', null, ['also', 'Child safety', 'submit']],
    ['report', 'report', 'Sam', '0', []],
    ['report-moderator', 'report', LONG, '1', ['Child safety', 'also']],
    ['report-failed', 'report', 'Sam', null, ['Other', 'submit']],
];
// The phone's looks: Light, Classic (the set 'dark') and Dark (the set 'night').
const LOOKS = [['light', 'light'], ['classic', 'dark'], ['dark', 'night']];

const problems = [];
const check = (ok, what) => { if (!ok) { problems.push(what); console.error(`  x ${what}`); } };
const browser = await chromium.launch();
let shots = 0;
try {
    const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
    await context.route('**/*', (route) => (route.request().url().startsWith(base) ? route.continue() : route.abort()));
    const page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`page error: ${e}`));
    for (const [look, set] of LOOKS) {
        for (const [name, view, who, sees, taps] of CASES) {
            await page.goto(`${base}/?set=${set}&case=${name}&view=${view}&name=${encodeURIComponent(who)}${sees === null ? '' : `&sees=${sees}`}`);
            await page.getByTestId(view === 'menu' ? 'member-more-menu' : `member-sheet-${view}`).waitFor();
            for (const tap of taps) {
                await (tap === 'also' || tap === 'submit' ? page.getByTestId(`member-sheet-${tap}`) : page.getByRole('button', { name: tap })).click();
                await page.waitForTimeout(120);
            }
            await page.waitForTimeout(350);
            const m = await page.evaluate(() => ({
                wide: document.documentElement.scrollWidth,
                buttons: Array.from(document.querySelectorAll('[role="button"], [role="checkbox"], button')).filter((b) => b.textContent).map((b) => {
                    const r = b.getBoundingClientRect();
                    return { id: b.getAttribute('data-testid'), text: b.textContent, h: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right };
                }),
            }));
            check(m.wide <= WIDTH, `${look} ${name}: no sideways scroll (${m.wide} wide)`);
            for (const b of m.buttons) {
                check(b.h >= (b.id ? 44 : 40) - 0.5, `${look} ${name}: "${b.text}" is ${b.h.toFixed(1)}dp tall`);
                check(b.left >= -0.5 && b.right <= WIDTH + 0.5, `${look} ${name}: "${b.text}" stays inside 320dp`);
                if (/^member-(sheet-(cancel|submit|ok)|more-)/.test(b.id ?? '')) check(b.top >= 0 && b.bottom <= HEIGHT + 0.5, `${look} ${name}: "${b.text}" is on the screen (${b.top.toFixed(0)} to ${b.bottom.toFixed(0)})`);
            }
            if (SHOTS) {
                await page.screenshot({ path: path.join(SHOTS, `${name}-${look}.png`) });
                shots++;
            }
        }
    }
} finally {
    await browser.close();
    server.close();
}
if (problems.length) { console.error(`\n${problems.length} problem(s)`); process.exit(1); }
console.log(SHOTS ? `\n${shots} shots in ${SHOTS}; all checks pass` : '\nAll checks pass');


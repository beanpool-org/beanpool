/**
 * Report and Block on the web (slice R2), in a real Chromium layout at 320 × 568 with 1.3x text, light and dark: the ⋯ menu,
 * the Report, Block (tick on and off) and Unblock sheets, Block beside an event's Report, and the bar that says a report did
 * not go (slice R3), each with a long name. It
 * photographs each and CHECKS what jsdom can't: nothing runs off sideways, the card stays inside the window, its buttons are
 * in view as it opens and 44 px or more, and every tick, reason and row is a 44 px target. Exits non-zero on a failed check.
 *
 * Nothing here touches a BeanPool node: every /api request but the directory's is aborted.
 *
 *   node e2e/member-sheet-shots.mjs [shots-dir]
 *
 * Run from apps/pwa: Tailwind reads its config from the working directory. Needs @beanpool/core built.
 */
/* global process, console, document, localStorage, URL, window */
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const PWA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(PWA_DIR);
const OUT_DIR = process.argv[2] ? path.resolve(process.argv[2]) : path.join(PWA_DIR, 'e2e', 'shots');
const W = 320, H = 568;
const VIEWS = [['menu'], ['report'], ['block'], ['block', 'also-report'], ['unblock'], ['event'], ['news']];

fs.mkdirSync(OUT_DIR, { recursive: true });
const server = await createServer({ configFile: path.join(PWA_DIR, 'vite.config.ts'), root: PWA_DIR, server: { port: 0 }, logLevel: 'error' });
await server.listen();
const base = `http://localhost:${server.httpServer.address().port}`;
const browser = await chromium.launch();
const failures = [];
const rows = [];

/** Runs in the page: the card and everything a thumb meets in it. */
const FIT = () => {
    const root = document.querySelector('[role="dialog"], [data-testid="report-news"]') ?? document.querySelector('[data-testid="event-detail"]');
    const r = root.getBoundingClientRect();
    const dialog = root.getAttribute('role') === 'dialog';
    const targets = dialog || root.matches('[data-testid="report-news"]') ? [...root.querySelectorAll('button, label')] : [...root.querySelectorAll('[data-testid="event-report"], [data-testid="block-author"]')];
    const foot = root.querySelector('[data-testid="member-sheet-actions"]')?.getBoundingClientRect();
    return {
        sideways: document.documentElement.scrollWidth > window.innerWidth || root.scrollWidth > root.clientWidth,
        inside: !dialog || (r.left >= 0 && r.right <= window.innerWidth && r.top >= 0 && r.bottom <= window.innerHeight),
        footInView: !foot || foot.bottom <= window.innerHeight,
        small: targets.filter((e) => Math.round(e.getBoundingClientRect().height) < 44).map((e) => `${e.textContent.trim()} ${Math.round(e.getBoundingClientRect().height)}`),
        // Words drawn outside their own box: over what is above or below them.
        spilling: [...root.querySelectorAll('button, label, p, h2')].filter((e) => e.scrollHeight > e.clientHeight + 2 && e.clientHeight > 0).map((e) => e.textContent.trim()),
        // A note box keeps the rows it asks for: a flex column with a height cap can squeeze it, and the words are cut.
        squashed: [...root.querySelectorAll('textarea')].flatMap((e) => {
            const s = window.getComputedStyle(e);
            const want = e.rows * parseFloat(s.lineHeight) + parseFloat(s.paddingTop) + parseFloat(s.paddingBottom);
            return e.clientHeight + 2 < want ? [`${e.clientHeight} of ${Math.round(want)}`] : [];
        }),
        card: `${Math.round(r.width)}x${Math.round(r.height)}`,
    };
};

try {
    for (const theme of ['light', 'dark']) {
        const context = await browser.newContext({ viewport: { width: W, height: H }, colorScheme: theme });
        await context.route('**/api/**', (route) => (new URL(route.request().url()).pathname === '/api/members'
            ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ publicKey: 'b'.repeat(64), callsign: 'B', nodeRole: 'moderator' }]) })
            : route.abort()));
        await context.addInitScript((th) => {
            localStorage.setItem('beanpool-theme-mode', th);
            document.addEventListener('DOMContentLoaded', () => {
                document.documentElement.classList.toggle('dark', th === 'dark');
                document.documentElement.classList.toggle('dark-theme', th === 'dark');
                document.documentElement.style.fontSize = '130%';
            });
        }, theme);
        for (const [view, tick] of VIEWS) {
            const page = await context.newPage();
            await page.goto(`${base}/e2e/member-sheet-harness.html?view=${view}`, { waitUntil: 'load', timeout: 180_000 }); // the first one waits for vite to scan every harness
            await page.waitForSelector(view === 'event' ? '[data-testid="block-author"]' : view === 'news' ? '[data-testid="report-news"]' : '[role="dialog"]', { timeout: 30_000 });
            if (tick) await page.click(`[data-testid="${tick}"]`);
            if (view === 'event') await page.locator('[data-testid="block-author"]').scrollIntoViewIfNeeded();
            await page.waitForTimeout(350);
            const name = `member-${view}${tick ? '-ticked' : ''}-${theme}`;
            await page.screenshot({ path: path.join(OUT_DIR, `${name}.png`) });
            const fit = await page.evaluate(FIT);
            if (fit.sideways) failures.push(`${name}: runs off sideways`);
            if (!fit.inside) failures.push(`${name}: the card leaves the window`);
            if (!fit.footInView) failures.push(`${name}: its buttons are out of view`);
            if (fit.spilling.length) failures.push(`${name}: drawn over its neighbour: ${fit.spilling.join(', ')}`);
            if (fit.small.length) failures.push(`${name}: under 44 px: ${fit.small.join(', ')}`);
            if (fit.squashed.length) failures.push(`${name}: the note box is squashed: ${fit.squashed.join(', ')}`);
            rows.push(`| ${name} | ${fit.card} |`);
            await page.close();
        }
        await context.close();
    }
} finally {
    await browser.close();
    await server.close();
}
console.log(`| shot | card |\n|---|---|\n${rows.join('\n')}`);
if (failures.length) { console.error(`\n${failures.length} failed:\n- ${failures.join('\n- ')}`); process.exit(1); }
console.log('\nAll checks passed.');

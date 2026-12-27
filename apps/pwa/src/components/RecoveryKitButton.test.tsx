/**
 * The recovery kit on the web (RecoveryKitButton, lib/recovery-kit.ts): one optional button by the 12 words that asks
 * first, then prints the kit from a frame that is gone afterwards. The browser's print is a stand-in.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RecoveryKitButton } from './RecoveryKitButton';
import { BRAND_SETS, KIT_WEB_RESTORE_STEPS, brandColours, brandGrounds, contrastRatio, type BrandSet } from '@beanpool/core';
import { KIT_FRAME_FALLBACK_MS, printKitInFrame, removeKitFrame } from '../lib/recovery-kit';

const WORDS = ['abandon', 'ability', 'able', 'about', 'above', 'absent', 'absorb', 'abstract', 'absurd', 'abuse', 'access', 'accident'];
const WARNING = 'Keep this page or file off cloud backups and chats. Anyone who has it can sign in as you.';
const FAILED = 'The recovery kit couldn’t be made in this browser. Write the 12 words down instead.';

afterEach(() => {
    cleanup();
    removeKitFrame();
    vi.useRealTimers();
});

function setup(print: (w: Window) => void) {
    const seen: { html: string; inDom: boolean }[] = [];
    const printer = vi.fn((w: Window) => {
        seen.push({ html: w.document.documentElement.outerHTML, inDom: document.querySelectorAll('iframe').length === 1 });
        print(w);
    });
    render(<RecoveryKitButton words={WORDS} print={printer} />);
    return { printer, seen };
}

describe('RecoveryKitButton', () => {
    it('is one button, and nothing without 12 words', () => {
        setup(() => {});
        expect(screen.getByRole('button', { name: 'Print or save your recovery kit' })).toBeTruthy();
        cleanup();
        render(<RecoveryKitButton words={WORDS.slice(0, 11)} />);
        expect(screen.queryByRole('button', { name: 'Print or save your recovery kit' })).toBeNull();
    });

    it('asks first with the warning; Cancel prints nothing and leaves no frame', () => {
        const { printer } = setup(() => {});
        fireEvent.click(screen.getByRole('button', { name: 'Print or save your recovery kit' }));
        expect(screen.getByText(WARNING)).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(printer).not.toHaveBeenCalled();
        expect(document.querySelector('iframe')).toBeNull();
        expect(screen.queryByText(WARNING)).toBeNull();
    });

    it('Continue prints the kit: all 12 words in order, no callsign, name or key; the frame is gone after the print', async () => {
        const { printer, seen } = setup((w) => { w.dispatchEvent(new Event('afterprint')); });
        fireEvent.click(screen.getByRole('button', { name: 'Print or save your recovery kit' }));
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        await vi.waitFor(() => expect(printer).toHaveBeenCalledTimes(1));
        expect(seen[0].inDom).toBe(true);
        const html = seen[0].html;
        expect(html).toContain('Your BeanPool recovery kit');
        let at = -1;
        for (const word of WORDS) {
            const found = html.indexOf(`>${word}<`, at + 1);
            expect(found, word).toBeGreaterThan(at);
            at = found;
        }
        expect(html).toContain(`Address: <strong>${window.location.origin}</strong>`);
        expect(html).not.toMatch(/callsign|publicKey|private/i);
        await vi.waitFor(() => expect(document.querySelector('iframe')).toBeNull());
        expect(screen.queryByText(/printed|saved|success/i)).toBeNull();
    });

    it('names the node the web app talks to (bp_node_url), not the page’s own address (review 4170915988)', async () => {
        localStorage.setItem('bp_node_url', 'http://192.168.1.20:8080/');
        try {
            const { printer, seen } = setup(() => {});
            fireEvent.click(screen.getByRole('button', { name: 'Print or save your recovery kit' }));
            fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
            await vi.waitFor(() => expect(printer).toHaveBeenCalledTimes(1));
            expect(seen[0].html).toContain('Community: <strong>192.168.1.20:8080</strong>');
            expect(seen[0].html).toContain('Address: <strong>http://192.168.1.20:8080</strong>');
            expect(seen[0].html).not.toContain(window.location.host);
        } finally {
            localStorage.removeItem('bp_node_url');
        }
    });

    it('when print throws: the frame is still removed, and the failure line shows', async () => {
        setup(() => { throw new Error('no print here'); });
        fireEvent.click(screen.getByRole('button', { name: 'Print or save your recovery kit' }));
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(await screen.findByText(FAILED)).toBeTruthy();
        expect(document.querySelector('iframe')).toBeNull();
    });
});

// The director's rule (review of #3114): a browser can't tell a print or save cancelled in its dialog from one done, so the
// kit alone never says "I still have my 12 words". One question after it, in the button's place; only Yes records it.
describe('after the kit: "Did you keep it somewhere safe?"', () => {
    const ASK = 'Did you keep it somewhere safe?';
    function printed(onKept: () => void, print: (w: Window) => void = () => {}) {
        render(<RecoveryKitButton words={WORDS} print={print} onKept={onKept} />);
        fireEvent.click(screen.getByRole('button', { name: 'Print or save your recovery kit' }));
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    }

    it('the print alone records nothing: the question comes in the button\'s place, with the focus', async () => {
        const onKept = vi.fn();
        printed(onKept);
        const group = await screen.findByRole('group', { name: ASK });
        // The question is drawn first and takes the focus a task later, in its useEffect: the update comes after the print's
        // await, not in a click, so React runs that effect after the commit rather than in it. Wait for the focus itself,
        // not only the question: on a loaded runner the test got here between the two, with the focus still on <body>
        // (CI 14 and 15 Nov). A question that never takes the focus still fails, at the wait's deadline.
        await waitFor(() => expect(document.activeElement).toBe(group));
        expect(onKept).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: "Yes, it's kept" })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Not yet' })).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Print or save your recovery kit' })).toBeNull();
        // Still no success line: the question asks, it says nothing was saved.
        expect(screen.queryByText(/printed|saved|success/i)).toBeNull();
    });

    it("Yes, it's kept: kept on the account, once, and the question goes", async () => {
        const onKept = vi.fn();
        printed(onKept);
        fireEvent.click(await screen.findByRole('button', { name: "Yes, it's kept" }));
        expect(onKept).toHaveBeenCalledTimes(1);
        expect(screen.queryByText(ASK)).toBeNull();
        expect(screen.getByRole('button', { name: 'Print or save your recovery kit' })).toBeTruthy();
    });

    it('Not yet: nothing recorded, and nothing asks again (no nag)', async () => {
        const onKept = vi.fn();
        printed(onKept);
        fireEvent.click(await screen.findByRole('button', { name: 'Not yet' }));
        expect(onKept).not.toHaveBeenCalled();
        expect(screen.queryByText(ASK)).toBeNull();
        expect(screen.getByRole('button', { name: 'Print or save your recovery kit' })).toBeTruthy();
        await new Promise((r) => setTimeout(r, 20));
        expect(screen.queryByText(ASK)).toBeNull();
        expect(onKept).not.toHaveBeenCalled();
    });

    it('answering gives the focus back to the kit button, never to the page (WCAG 2.4.3; review of #3114 at a3aa15f9)', async () => {
        for (const answer of ["Yes, it's kept", 'Not yet']) {
            printed(vi.fn());
            fireEvent.click(await screen.findByRole('button', { name: answer }));
            const kit = screen.getByRole('button', { name: 'Print or save your recovery kit' });
            expect(document.activeElement).toBe(kit);
            expect(document.activeElement).not.toBe(document.body);
            cleanup();
        }
    });

    it('a kit that could not be made asks nothing and records nothing; with no onKept, nothing is asked', async () => {
        const onKept = vi.fn();
        printed(onKept, () => { throw new Error('no print here'); });
        expect(await screen.findByText(FAILED)).toBeTruthy();
        expect(screen.queryByText(ASK)).toBeNull();
        expect(onKept).not.toHaveBeenCalled();
        cleanup();
        const { printer } = setup(() => {});
        fireEvent.click(screen.getByRole('button', { name: 'Print or save your recovery kit' }));
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        await vi.waitFor(() => expect(printer).toHaveBeenCalledTimes(1));
        await new Promise((r) => setTimeout(r, 20));
        expect(screen.queryByText(ASK)).toBeNull();
    });
});

describe('printKitInFrame', () => {
    const frames = () => document.querySelectorAll('iframe').length;

    it('keeps the frame after print() returns, and removes it on the frame’s afterprint (review 4170916062)', async () => {
        let w: Window | null = null;
        expect(await printKitInFrame('<p>x</p>', (win) => { w = win; })).toBe('done');
        expect(frames()).toBe(1);
        expect(document.querySelector('iframe')!.contentDocument!.body.innerHTML).toBe('<p>x</p>');
        w!.dispatchEvent(new Event('afterprint'));
        expect(frames()).toBe(0);
    });

    it('removes the frame after the fallback when afterprint never comes', async () => {
        vi.useFakeTimers();
        expect(KIT_FRAME_FALLBACK_MS).toBeGreaterThanOrEqual(60_000);
        expect(await printKitInFrame('<p>x</p>', () => {})).toBe('done');
        vi.advanceTimersByTime(KIT_FRAME_FALLBACK_MS - 1);
        expect(frames()).toBe(1);
        vi.advanceTimersByTime(1);
        expect(frames()).toBe(0);
    });

    it('never leaves a second frame: the next kit request removes the last one first', async () => {
        await printKitInFrame('<p>one</p>', () => {});
        let seen = -1;
        await printKitInFrame('<p>two</p>', () => { seen = frames(); });
        expect(seen).toBe(1);
        expect(frames()).toBe(1);
        expect(document.querySelector('iframe')!.contentDocument!.body.innerHTML).toBe('<p>two</p>');
    });

    it('removes the frame at once when print throws', async () => {
        expect(await printKitInFrame('<p>x</p>', () => { throw new Error('x'); })).toBe('failed');
        expect(frames()).toBe(0);
    });
});

describe('the kit’s web steps match the web app’s screens (review 4170915901)', () => {
    const src = (rel: string) => readFileSync(resolve(__dirname, rel), 'utf8');
    const app = src('../App.tsx');
    const lobby = src('../pages/GuestLobby.tsx');
    const join = src('./WebJoin.tsx');
    const frontDoor = src('./FrontDoor.tsx');
    // The words as a member reads them in English: the emoji beside its words, and a sentence through the words layer
    // ({t('…')}, translated for other languages) as its English.
    const welcome = src('../pages/WelcomePage.tsx').replace(/<span aria-hidden="true">🔑<\/span> /g, '🔑 ')
        .replace(/\{t\('((?:[^'\\]|\\.)*)'\)\}/g, '$1');
    const between = (text: string, from: string, to: string) => text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from)));
    const named = KIT_WEB_RESTORE_STEPS.join('\n').match(/“[^”]+”/g)!.map((q) => q.slice(1, -1));

    it('every button the steps name is on a web restore screen', () => {
        expect(named).toEqual(['Already have BeanPool?', "I've used BeanPool before", 'Use my 12 words', '🔑 Recover with 12 Words', 'Recover Identity']);
        for (const name of named) expect([lobby, join, welcome, frontDoor].some((s) => s.includes(name))).toBe(true);
    });

    it('the global community: its address opens the lobby, whose "Already have BeanPool?" opens the ways back', () => {
        expect(app).toMatch(/visitorsSeeListings\(info\) && !inFlight && !askDoor \? \{ kind: 'lobby'/);
        // Only a community's own Ask to join (`/app?door=ask`) skips the lobby; the address the kit names opens it as before.
        expect(app).toMatch(/const askDoor = new URLSearchParams\(window\.location\.search\)\.get\('door'\) === 'ask';/);
        const have = between(lobby, 'data-testid="lobby-have-account"', '</button>');
        expect(have).toContain("openJoin('restore')");
        expect(have).toContain('Already have BeanPool?');
        // An open door: WebJoin's "Bring your account here", whatever the node's words door says.
        const restore = between(join, "case 'restore':", "case 'name':");
        expect(restore).toContain("onRestore('words')");
        expect(restore).toMatch(/Use my 12 words/);
        expect(restore).not.toMatch(/wordsDoor|wordsOpen/);
        // A shut door: WelcomePage opens on the member options, whose words button is "🔑 Recover with 12 Words".
        expect(welcome).toContain("useState(() => start === 'restore' ||");
        expect(welcome).toMatch(/setShowRecovery\(true\); setError\(null\); \}\}[\s\S]{0,900}🔑 Recover with 12 Words/);
    });

    it('a local community: the front door’s "I\'ve used BeanPool before" (W1), and an open door’s "Already have BeanPool?"', () => {
        const door = between(welcome, '/* ===== THE FRONT DOOR', '/* ===== YOUR INVITE');
        expect(door).toContain('<FrontDoor');
        expect(door).toContain('onUsedBefore={() => { setError(null); setShowMemberOptions(true); }}');
        expect(frontDoor).toContain("{t(\"I've used BeanPool before\")}");
        expect(between(join, "case 'lobby':", "case 'guard':")).toContain('Already have BeanPool?');
        // Every way ends at the twelve boxes and "Recover Identity".
        expect(between(welcome, '/* ===== RECOVERY FROM 12 WORDS ===== */', '← ')).toContain("'Recover Identity'");
    });
});

describe('where the button is', () => {
    const welcome = readFileSync(resolve(__dirname, '../pages/WelcomePage.tsx'), 'utf8');
    const wayBack = readFileSync(resolve(__dirname, './WayBackScreen.tsx'), 'utf8');
    const lib = readFileSync(resolve(__dirname, '../lib/recovery-kit.ts'), 'utf8');
    const button = readFileSync(resolve(__dirname, './RecoveryKitButton.tsx'), 'utf8');

    it('sits by the joining step’s words and by the 12 words on Settings’ Your way back in', () => {
        const grid = welcome.indexOf('data-testid="backup-words"');
        const kit = welcome.indexOf('<RecoveryKitButton words={pendingWords');
        expect(kit).toBeGreaterThan(grid);
        expect(kit).toBeLessThan(welcome.indexOf('I\'ve written these words down somewhere safe'));
        const shown = wayBack.indexOf('data-testid="seed-words"');
        const sKit = wayBack.indexOf('<RecoveryKitButton words={drawn}');
        expect(shown).toBeGreaterThan(-1);
        expect(sKit).toBeGreaterThan(shown);
        expect(sKit).toBeLessThan(wayBack.indexOf('data-testid="way-back-sign-in"'));
    });

    it('never gates joining: Next is disabled only while loading and does not mention the kit', () => {
        const next = welcome.lastIndexOf('<button', welcome.indexOf('Next →'));
        const block = welcome.slice(next, welcome.indexOf('Next →'));
        expect(block).toContain('disabled={loading}');
        expect(block).not.toMatch(/[Kk]it/);
    });

    it('sends the words nowhere else: no console, storage, URL or clipboard', () => {
        for (const src of [lib, button]) {
            expect(src).not.toMatch(/console\.|localStorage|sessionStorage|indexedDB|clipboard|location\.(href|hash|search)\s*=|history\.|window\.open/);
        }
    });

    it('is a 44px target whose label wraps', () => {
        expect(button).toMatch(/minHeight: 44|min-h-\[44px\]/);
        expect(button).toMatch(/whiteSpace: 'normal'|whitespace-normal/);
    });
});

describe('the kit button reads in every look (rehearsal 14 Oct S12)', () => {
    /**
     * The web's page, sunken row and card grounds in one set, read from index.css as the brand-colours test reads them: since
     * slice T1 each of --bg-primary / --bg-secondary / --bg-card is declared under :root and :root.dark-theme as the library's
     * web ground, which the Tailwind plugin writes per set (Light, Classic, and Dark's own block), so a set's grounds are
     * brandGrounds(set).web.
     */
    const WEB_GROUND = { '--bg-primary': ['--bp-web-page', 'page'], '--bg-secondary': ['--bp-web-sunken', 'sunken'], '--bg-card': ['--bp-web-card', 'card'] } as const;
    function grounds(set: BrandSet): string[] {
        const css = readFileSync(resolve(__dirname, '../index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        return Object.entries(WEB_GROUND).map(([name, [variable, ground]]) => {
            const declared = [...css.matchAll(new RegExp(`${name}:\\s*([^;]+);`, 'g'))].map(m => m[1].trim());
            expect(declared, `${name} in index.css, under :root then :root.dark-theme`).toEqual([`var(${variable})`, `var(${variable})`]);
            return brandGrounds(set).web[ground];
        });
    }

    it('names the library ink, not a hex, and clears 4.5:1 on every web ground in every set (Light, Classic, Dark)', () => {
        render(<RecoveryKitButton words={WORDS} />);
        const button = screen.getByRole('button', { name: /recovery kit/i });
        // jsdom keeps a var() colour only in the style attribute.
        expect(button.getAttribute('style')).toMatch(/border: 1px solid var\(--bp-ink-accent\);.*color: var\(--bp-ink-accent\)/);
        expect(button.getAttribute('style')).not.toMatch(/#[0-9a-f]{3,6}/i);
        expect(grounds('dark')).toContain('#384038');
        for (const set of BRAND_SETS) {
            for (const ground of grounds(set)) {
                expect(contrastRatio(brandColours(set).ink.accent, ground), `${set} on ${ground}`).toBeGreaterThanOrEqual(4.5);
            }
        }
        // What it was: the blue on dark's --bg-secondary.
        expect(contrastRatio('#2563eb', '#384038')).toBeLessThan(2.1);
    });
});

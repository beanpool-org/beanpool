import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import '@testing-library/jest-dom';
import { DesktopInstallSteps, type InstallEnv } from './InstallPrompt';
import { BeanPoolSettingsGroup } from '../pages/SettingsPage';

const WINDOWS = 'Windows NT 10.0; Win64; x64';
const MAC = 'Macintosh; Intel Mac OS X 10_15_7';
const LINUX = 'X11; Linux x86_64';
const ANDROID = 'Linux; Android 14';

const chrome = (system: string) => `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36`;
const edge = (system: string) => `${chrome(system)} Edg/141.0.0.0`;
const firefox = (system: string) => `Mozilla/5.0 (${system}; rv:146.0) Gecko/20100101 Firefox/146.0`;
const safari = (system: string) => `Mozilla/5.0 (${system}) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15`;

const env = (userAgent: string, more: Partial<InstallEnv> = {}): InstallEnv => ({ userAgent, maxTouchPoints: 0, brave: false, ...more });

const CHROMIUM = 'Look for the install icon (⊕) in your browser\'s address bar, or use your browser menu → "Install app"';
const SAFARI_MAC = "In Safari's menu bar, choose File → Add to Dock. This needs macOS Sonoma 14 or later.";
const FIREFOX_WINDOWS = 'In Firefox 143 or newer, click the button in the address bar that adds this site to your taskbar.';
const FIREFOX_MAC = "Firefox can't install it on a Mac. BeanPool works the same in a tab. To install it, use Chrome, Edge or Safari.";
const FIREFOX_LINUX = "Firefox can't install it on Linux. BeanPool works the same in a tab. To install it, use Chrome or Edge.";
const TABLET = "Open your browser's menu, or the Share button on an iPad, and choose Add to Home Screen.";

// Browser by system: what the steps say when the browser gave no install prompt.
const TABLE: [string, InstallEnv, string][] = [
    ['Chrome on Windows', env(chrome(WINDOWS)), CHROMIUM],
    ['Chrome on a Mac', env(chrome(MAC)), CHROMIUM],
    ['Chrome on Linux', env(chrome(LINUX)), CHROMIUM],
    ['Edge on Windows', env(edge(WINDOWS)), CHROMIUM],
    ['Edge on a Mac', env(edge(MAC)), CHROMIUM],
    ['Edge on Linux', env(edge(LINUX)), CHROMIUM],
    ['Brave on Linux', env(chrome(LINUX), { brave: true }), CHROMIUM],
    ['Chrome on an Android tablet', env(chrome(ANDROID)), CHROMIUM],
    ['Safari on a Mac', env(safari(MAC)), SAFARI_MAC],
    ['Firefox on Windows', env(firefox(WINDOWS)), FIREFOX_WINDOWS],
    ['Firefox on a Mac', env(firefox(MAC)), FIREFOX_MAC],
    ['Firefox on Linux', env(firefox(LINUX)), FIREFOX_LINUX],
    ['Firefox on an Android tablet', env(firefox('Android 14; Tablet')), TABLET],
    ['Safari on an iPad asking for desktop sites', env(safari(MAC), { maxTouchPoints: 5 }), TABLET],
    ['Safari on an iPad', env(safari('iPad; CPU OS 18_0 like Mac OS X'), { maxTouchPoints: 5 }), TABLET],
    ['a browser not told apart', env('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) SomeBrowser/1.0'), CHROMIUM],
];

describe('install steps that are true in each browser', () => {
    afterEach(cleanup);

    it.each(TABLE)('%s', (_name, browser, words) => {
        render(<DesktopInstallSteps env={browser} />);
        expect(screen.getByTestId('desktop-install-steps').textContent).toBe(words);
    });
});

describe('Settings, Install on this computer', () => {
    beforeEach(() => {
        window.matchMedia = vi.fn().mockImplementation((query: string) => ({ matches: false, media: query })) as any;
        vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(firefox(LINUX));
    });
    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
    });

    it('says before the tap that it is this web app, then shows this browser\'s own steps', () => {
        render(<BeanPoolSettingsGroup onHelp={() => {}} onSuggest={() => {}} />);
        const row = screen.getByTestId('settings-install-computer');
        expect(row).toHaveTextContent("It's this same web app in its own window, not a separate program.");

        fireEvent.click(row);
        expect(screen.getByTestId('desktop-install-steps').textContent).toBe(FIREFOX_LINUX);
    });
});

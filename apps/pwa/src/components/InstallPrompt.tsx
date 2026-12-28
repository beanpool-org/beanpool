/**
 * InstallPrompt — PWA Install helpers & Desktop steps (front doors S4)
 *
 * S4: The floating install banner on phones has been removed to prevent the "two icons"
 * problem and guide phone users to the native app instead.
 * Desktop install promotion now lives in Settings ("Install on this computer"),
 * triggering the deferred beforeinstallprompt or showing instructions.
 */

import { useState, useEffect } from 'react';
import { t, word } from '@beanpool/core';
import { browserName, isIos, pushEnv, type PushEnv } from '../lib/web-push';
import { Sentence } from './Sentence';

/** Detect if running as installed PWA (standalone mode) */
export function isInstalled(): boolean {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(display-mode: standalone)').matches
        || (window.navigator as any).standalone === true;
}

let globalDeferredPrompt: any = null;
const promptListeners = new Set<(prompt: any) => void>();

if (typeof window !== 'undefined') {
    window.addEventListener('beforeinstallprompt', (e: Event) => {
        e.preventDefault();
        globalDeferredPrompt = e;
        promptListeners.forEach(listener => listener(e));
    });

    window.addEventListener('appinstalled', () => {
        globalDeferredPrompt = null;
        promptListeners.forEach(listener => listener(null));
    });
}

/**
 * Clear the deferred install prompt once consumed or dismissed.
 */
export function clearDeferredPrompt(): void {
    globalDeferredPrompt = null;
    promptListeners.forEach(listener => listener(null));
}

/**
 * Access the deferred install prompt on desktop.
 */
export function useDeferredInstallPrompt() {
    const [prompt, setPrompt] = useState<any>(globalDeferredPrompt);

    useEffect(() => {
        const handler = (p: any) => setPrompt(p);
        promptListeners.add(handler);
        return () => {
            promptListeners.delete(handler);
        };
    }, []);

    return prompt;
}

export type InstallEnv = Pick<PushEnv, 'userAgent' | 'maxTouchPoints' | 'brave'>;

/** Which install steps are true in this browser. `prompt-or-menu` is Chrome, Edge and other Chromium, and any browser not told apart. */
export type InstallPlace = 'prompt-or-menu' | 'safari-mac' | 'firefox-windows' | 'firefox-mac' | 'firefox-linux' | 'tablet';

export function installPlace(env: InstallEnv): InstallPlace {
    // A tablet is wide enough to be offered this row. No iPad browser has a Mac's Dock or a computer's address bar button.
    if (isIos(env)) return 'tablet';
    const browser = browserName(env);
    if (browser === 'Firefox') {
        if (/\bAndroid\b/.test(env.userAgent)) return 'tablet';
        if (/\bWindows\b/.test(env.userAgent)) return 'firefox-windows';
        return /\bMacintosh\b/.test(env.userAgent) ? 'firefox-mac' : 'firefox-linux';
    }
    if (browser === 'Safari' && /\bMacintosh\b/.test(env.userAgent)) return 'safari-mac';
    return 'prompt-or-menu';
}

// Each vendor's own steps: Safari support.apple.com/en-us/104996; Firefox support.mozilla.org/en-US/kb/web-apps-firefox-windows
// (Windows only); iPad support.apple.com/guide/ipad/open-as-web-app-ipad8f1f7a29/ipados.
const STEPS = {
    'safari-mac': word("In Safari's menu bar, choose File → Add to Dock. This needs macOS Sonoma 14 or later."),
    'firefox-windows': word('In Firefox 143 or newer, click the button in the address bar that adds this site to your taskbar.'),
    'firefox-mac': word("Firefox can't install it on a Mac. BeanPool works the same in a tab. To install it, use Chrome, Edge or Safari."),
    'firefox-linux': word("Firefox can't install it on Linux. BeanPool works the same in a tab. To install it, use Chrome or Edge."),
    tablet: word("Open your browser's menu, or the Share button on an iPad, and choose Add to Home Screen."),
} as const satisfies Record<Exclude<InstallPlace, 'prompt-or-menu'>, string>;

/**
 * Desktop installation instructions shown when browser has no beforeinstallprompt.
 */
export function DesktopInstallSteps({ env = pushEnv() }: { env?: InstallEnv }) {
    const place = installPlace(env);
    return (
        <div
            className="p-3 rounded-xl bg-nature-100 dark:bg-nature-800 text-xs text-nature-700 dark:text-nature-200 leading-relaxed mt-2"
            data-testid="desktop-install-steps"
        >
            {place === 'prompt-or-menu' ? (
                <Sentence
                    text={t('Look for the {icon} (⊕) in your browser\'s address bar, or use your browser menu → "Install app"')}
                    parts={{
                        icon: <strong className="font-semibold text-bp-commit-fill dark:text-blue-300">{t('install icon')}</strong>,
                    }}
                />
            ) : t(STEPS[place])}
        </div>
    );
}

/**
 * InstallPrompt banner is removed on phones and desktop (front doors S4).
 * Retained for backwards compatibility returning null.
 */
export function InstallPrompt(_props?: { hidden?: boolean }) {
    return null;
}

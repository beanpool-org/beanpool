/**
 * The dialog that tells the member a report did not go (utils/reports-not-sent.ts): what it says, that it is shown only with the
 * app open and unlocked, that a second never opens over one left open, and that only the member's OK ends it. What is given up
 * on, and when, is blocklist-per-account.test.ts's. The Alert goes through App Lock's own wrapper (AppLock.tsx), as in the app.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const phone = vi.hoisted(() => ({
    appState: 'active',
    kept: [] as { name?: string; childSafety: boolean }[],
    /** Each dialog opened, in order: an iPhone draws each over the one before, until a press of it takes it off the screen. */
    alerts: [] as { title: string; message: string; ok: () => void; replaced: () => void; open: boolean }[],
    /** The app's Alert, as App Lock wraps it. */
    alert: null as null | ((...args: any[]) => void),
}));
vi.mock('react-native', () => ({
    AppState: { get currentState() { return phone.appState; } },
    StyleSheet: { create: <T,>(s: T) => s, absoluteFillObject: {} },
    View: () => null, Text: () => null, Pressable: () => null,
}));
vi.mock('../../app/ThemeContext', () => ({ useTheme: () => ({ theme: 'light' }) }));
vi.mock('../keyboard-alert', () => ({ Alert: { alert: (...args: any[]) => phone.alert!(...args) } }));
vi.mock('../blocklist', () => ({
    notSentReports: vi.fn(async () => (phone.kept.length ? { reports: [...phone.kept], told: async () => { phone.kept = []; } } : null)),
}));

let tell: () => Promise<void>;
let lock: typeof import('../app-lock-screen');
beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 27) });
    Object.assign(phone, { appState: 'active', kept: [{ name: 'Sam', childSafety: true }], alerts: [] });
    const { lockAwareAlert } = await import('../../components/AppLock');
    phone.alert = lockAwareAlert((title, message, buttons, options) => {
        const alert = { title, message: message ?? '', ok: () => { alert.open = false; buttons![0].onPress!(); }, replaced: () => { alert.open = false; options!.onDismiss!(); }, open: true };
        phone.alerts.push(alert);
    });
    lock = await import('../app-lock-screen');
    lock.setAppLockLaunchDecided();
    tell = (await import('../reports-not-sent')).tellReportsNotSent;
});
afterEach(() => { vi.useRealTimers(); });

const HOUR = 60 * 60_000;
const upNow = () => phone.alerts.filter((a) => a.open).length;
/** Asked, with nothing waited for: a lock screen may hold it. */
const ask = async () => { void tell(); for (let i = 0; i < 5; i++) await Promise.resolve(); };

describe('a report that did not go is told to the member', () => {
    it('whose it was, how to send it again, and for Child safety what to do now; OK ends it', async () => {
        await tell();
        expect(phone.alerts).toEqual([expect.objectContaining({
            title: 'Report not sent',
            message: "Your report about Sam did not go.\n\nTo send a report again, open the member's profile, tap ⋯ (More options), then Report.\n\nIf a child is in danger right now, call your local emergency number first.",
        })]);
        phone.alerts[0].ok();
        expect(phone.kept).toEqual([]);
        await tell();
        expect(phone.alerts).toHaveLength(1);
        // The next one given up on is told at once.
        phone.kept = [{ childSafety: false }];
        await tell();
        expect(phone.alerts).toHaveLength(2);
        expect(phone.alerts[1].message).toMatch(/^Your report about a member did not go\./);
    });

    it('never in the background: it waits for the app to be open', async () => {
        for (const state of ['background', 'inactive']) {
            phone.appState = state;
            await tell();
        }
        expect(phone.alerts).toEqual([]);
        expect(phone.kept).toHaveLength(1);
        phone.appState = 'active';
        await tell();
        expect(phone.alerts).toHaveLength(1);
    });

    // The deciding review of #3521: opened again after 4 minutes, an iPhone drew a second dialog over one left open.
    it('one dialog while it is open, however long the member leaves it there', async () => {
        await Promise.all([tell(), tell()]);
        for (let i = 0; i < 30; i++) {
            vi.setSystemTime(Date.now() + HOUR);
            await tell();
        }
        expect(phone.alerts).toHaveLength(1);
        phone.alerts[0].ok();
        expect(phone.kept).toEqual([]);
    });

    it('one that closed without OK (Android puts another dialog in its place) comes back with the next retry', async () => {
        await tell();
        phone.alerts[0].replaced();
        expect(phone.kept).toHaveLength(1);
        await tell();
        expect(phone.alerts).toHaveLength(2);
        expect(upNow()).toBe(1);
    });

    it('App Lock: not drawn over the lock screen, and once it is unlocked, once', async () => {
        lock.setAppLocked(true);
        await ask();
        await ask();
        expect(phone.alerts).toEqual([]);
        lock.setAppLocked(false);
        await vi.waitFor(() => expect(phone.alerts).toHaveLength(1));
    });

    it('App Lock: left open as the phone locks, no second; OK pressed behind the lock is not the member\'s, and it comes back after the unlock', async () => {
        await tell();
        lock.setAppLocked(true);
        lock.setAppLocked(false);
        await tell();
        expect(phone.alerts).toHaveLength(1);
        lock.setAppLocked(true);
        phone.alerts[0].ok();
        expect(phone.kept).toHaveLength(1);
        lock.setAppLocked(false);
        await tell();
        expect(phone.alerts).toHaveLength(2);
        phone.alerts[1].ok();
        expect(phone.kept).toEqual([]);
    });

    it('the app listens for it from its start, before the first retry', () => {
        const layout = readFileSync(join(__dirname, '..', '..', 'app', '_layout.tsx'), 'utf8');
        const listens = layout.indexOf('DeviceEventEmitter.addListener(REPORTS_NOT_SENT_EVENT, () => { void tellReportsNotSent(); });');
        expect(listens).toBeGreaterThan(0);
        expect(listens).toBeLessThan(layout.indexOf('void retryPendingReports();'));
        expect(layout).toContain('notSentSub.remove();');
    });
});

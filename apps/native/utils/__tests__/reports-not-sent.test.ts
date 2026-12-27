/**
 * The dialog that tells the member a report did not go (utils/reports-not-sent.ts): what it says, that it is shown only with the
 * app open and never twice at once, and that only OK ends it. What is given up on, and when, is blocklist-per-account.test.ts's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const phone = vi.hoisted(() => ({
    appState: 'active',
    kept: [] as { name?: string; childSafety: boolean }[],
    alerts: [] as { title: string; message: string; ok: () => void }[],
}));
vi.mock('react-native', () => ({ AppState: { get currentState() { return phone.appState; } } }));
vi.mock('../keyboard-alert', () => ({
    Alert: { alert: (title: string, message: string, buttons: { text: string; onPress: () => void }[]) => { phone.alerts.push({ title, message, ok: buttons[0].onPress }); } },
}));
vi.mock('../blocklist', () => ({
    notSentReports: vi.fn(async () => (phone.kept.length ? { reports: [...phone.kept], told: async () => { phone.kept = []; } } : null)),
}));

let tell: () => Promise<void>;
beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 27) });
    Object.assign(phone, { appState: 'active', kept: [{ name: 'Sam', childSafety: true }], alerts: [] });
    tell = (await import('../reports-not-sent')).tellReportsNotSent;
});
afterEach(() => { vi.useRealTimers(); });

const MINUTE = 60_000;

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

    it('one dialog while it is open; one that went without OK comes back with the next retry', async () => {
        await Promise.all([tell(), tell()]);
        vi.setSystemTime(Date.now() + MINUTE);
        await tell();
        expect(phone.alerts).toHaveLength(1);
        vi.setSystemTime(Date.now() + 4 * MINUTE);
        await tell();
        expect(phone.alerts).toHaveLength(2);
    });

    it('the app listens for it from its start, before the first retry', () => {
        const layout = readFileSync(join(__dirname, '..', '..', 'app', '_layout.tsx'), 'utf8');
        const listens = layout.indexOf('DeviceEventEmitter.addListener(REPORTS_NOT_SENT_EVENT, () => { void tellReportsNotSent(); });');
        expect(listens).toBeGreaterThan(0);
        expect(listens).toBeLessThan(layout.indexOf('void retryPendingReports();'));
        expect(layout).toContain('notSentSub.remove();');
    });
});

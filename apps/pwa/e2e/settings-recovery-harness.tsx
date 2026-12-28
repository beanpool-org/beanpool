/**
 * Settings as the member sees it, rendered by the real SettingsPage so signin-recovery-check.mjs can photograph and measure
 * Your way back in (slice AS5): its row on the menu, its screen (`?mode=way-back`) and My key code (`?mode=key-code`), for a
 * browser that holds the 12 words (`?words=1`) and one restored from a sign-in copy without them (`?words=0`,
 * web-restore.ts). The words are made up, so no picture ever has real ones. The node's answers (the list of sign-ins, POST
 * /api/recovery/shares/status) come from the check's page route, never a node; the harness stores no identity, so nothing
 * is signed. The look is the stored one (lib/useTheme.ts), as in the app.
 */
import { createRoot } from 'react-dom/client';
import { SettingsPage } from '../src/pages/SettingsPage';
import type { BeanPoolIdentity } from '../src/lib/identity';
import { useTheme } from '../src/lib/useTheme';
import '../src/index.css';

const params = new URLSearchParams(window.location.search);
/** Made up, and wider than the widest word of the real list (94 px at 320 px and 1.3x text). */
const WORDS = Array.from({ length: 12 }, (_, i) => `madewup${String.fromCharCode(97 + i)}`);
const identity: BeanPoolIdentity = {
    publicKey: 'a1'.repeat(32),
    privateKey: 'b2'.repeat(48),
    callsign: 'Harness',
    createdAt: '2026-09-26T00:00:00.000Z',
    ...(params.get('words') === '1' ? { mnemonic: WORDS } : {}),
};

function Harness() {
    useTheme();
    return (
        <SettingsPage
            identity={identity}
            onIdentityUpdated={() => {}}
            onBack={() => {}}
            themePreference="system"
            onThemePreferenceChange={() => {}}
            initialMode={(params.get('mode') ?? undefined) as Parameters<typeof SettingsPage>[0]['initialMode']}
        />
    );
}

createRoot(document.getElementById('root')!).render(<Harness />);

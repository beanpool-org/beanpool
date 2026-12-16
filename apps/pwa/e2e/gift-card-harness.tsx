/**
 * The real HomePage and App's real GiftMomentHost on their own, for e2e/gift-card-shots.mjs (credit unlock FO4): Home's gift
 * card, its band, the thank-you, and the sheets over any screen, with the real stylesheet; every /api call is answered by
 * Playwright. The composer is App's, so here it is a recorder (`window.__composer`, `window.__navigated`). A spending door's
 * refusal and a Post's answer are handed in as the screens hand them (`window.__refused`, `window.__posted`).
 */
import { createRoot } from 'react-dom/client';
import { HomePage } from '../src/pages/HomePage';
import { GiftMomentHost } from '../src/components/GiftCard';
import { giftSheetFor, giftThanksFor } from '../src/lib/gift-moment';
import { useTheme } from '../src/lib/useTheme';
import '../src/index.css';

const IDENTITY = { publicKey: 'a'.repeat(64), privateKey: '', callsign: 'Sam', createdAt: '2026-01-01T00:00:00.000Z' };
const w = window as unknown as { __composer: unknown[]; __navigated: string[]; __refused: (e: unknown) => boolean; __posted: (a: unknown) => boolean };
w.__composer = [];
w.__navigated = [];
w.__refused = (e) => giftSheetFor(e);
w.__posted = (a) => giftThanksFor(a as never);

function Harness() {
    useTheme();
    const navigate = (tab: string) => { w.__navigated.push(tab); };
    const compose = (draft: unknown) => { w.__composer.push(draft); };
    return (
        <div style={{ display: 'flex' }}>
            {window.innerWidth >= 768 && <div style={{ width: 256, flex: 'none' }} />}
            <div style={{ flex: '1 1 0', minWidth: 0 }}>
                <HomePage identity={IDENTITY as never} onNavigate={navigate} onComposer={compose} />
            </div>
            <GiftMomentHost community="Riverside" me="Sam" beans onComposer={compose} onNavigate={navigate} />
        </div>
    );
}

createRoot(document.getElementById('root')!).render(<Harness />);

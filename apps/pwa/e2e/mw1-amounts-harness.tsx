/**
 * Money words, slice MW1: how an amount looks on the web. The real Market page (its views and a listing), Your deals and the
 * Ledger's Wallet, so each can be photographed at 320 × 569 with 130% text, light and dark, in a chosen language. The node's
 * answers are e2e/mw1-amounts-shots.mjs routes; nothing leaves the machine.
 */
import { createRoot } from 'react-dom/client';
import { MarketplacePage } from '../src/pages/MarketplacePage';
import { LedgerPage } from '../src/pages/LedgerPage';
import { MyDealsModal } from '../src/components/MyDealsModal';
import { showLanguage } from '../src/lib/language';
import type { BeanPoolIdentity } from '../src/lib/identity';
import '../src/index.css';

const q = new URLSearchParams(window.location.search);
if (q.get('dark') === '1') document.documentElement.classList.add('dark', 'dark-theme');
else document.documentElement.classList.remove('dark', 'dark-theme');

const identity: BeanPoolIdentity = { publicKey: 'me-key', privateKey: '00'.repeat(32), callsign: 'Ana', createdAt: '2026-09-01T00:00:00.000Z' };
const view = q.get('view');
const open = q.get('open');
const deal = (id: string, status: 'completed' | 'cancelled' | 'pending', bought: boolean, amount_c: number) => ({
    id, postId: `p-${id}`, postTitle: 'A trailer load of firewood', status, amount_c, createdAt: '2026-12-20T00:00:00.000Z',
    buyerPublicKey: bought ? 'me-key' : 'rob-key', buyerCallsign: bought ? 'Ana' : 'Rob', sellerPublicKey: bought ? 'rob-key' : 'me-key', sellerCallsign: bought ? 'Rob' : 'Ana',
});

void showLanguage((q.get('lang') ?? 'en') as Parameters<typeof showLanguage>[0]).then(() => {
    createRoot(document.getElementById('root')!).render(
        view === 'ledger' ? <LedgerPage identity={identity} isMember={true} />
            : view === 'deals' ? <MyDealsModal visible identity={identity} onClose={() => {}} initialTab="history" posts={[]}
                transactions={[deal('a', 'completed', true, 150000), deal('b', 'completed', false, 1478), deal('c', 'cancelled', true, 100)]} />
                : <MarketplacePage identity={identity} isMember={true} openPostId={open} onPostOpened={() => {}} transactions={[]} />,
    );
});

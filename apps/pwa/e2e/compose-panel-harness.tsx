/**
 * The map's New Post panel and the Your deals sheet at the narrowest width, for e2e/compose-panel-320.mjs: the real MapPage with
 * its New Post form open on a draft (?view=offer: the gift ideas' "Lemons from my tree", no price filled in; ?view=need), and the
 * real MyDealsModal on In Progress (?view=deals, &bills=1 for its fourth tab), with the real stylesheet. Nothing here talks to a
 * node: Playwright answers every /api request. &dark=1 for the dark scheme.
 */
import { createRoot } from 'react-dom/client';
import { MapPage } from '../src/pages/MapPage';
import { MyDealsModal } from '../src/components/MyDealsModal';
import '../src/index.css';

const q = new URLSearchParams(location.search);
if (q.get('dark') === '1') document.documentElement.classList.add('dark', 'dark-theme');

const ME = 'a'.repeat(64);
const THEM = 'b'.repeat(64);
const IDENTITY = { publicKey: ME, privateKey: '', callsign: 'You', createdAt: new Date().toISOString() };

// One deal under way, so In Progress carries its count beside the word (the widest tab).
const NOW = new Date().toISOString();
const TXS = [{
    id: 'tx-1', postId: 'p-1', postTitle: 'Duck eggs', postType: 'offer', postAuthorPublicKey: THEM, buyerPublicKey: ME, sellerPublicKey: THEM,
    buyerCallsign: 'You', sellerCallsign: 'Wren', credits: 5, status: 'pending', createdAt: NOW, updatedAt: NOW,
}];

function Harness() {
    const view = q.get('view');
    if (view === 'deals') {
        return <MyDealsModal visible identity={{ publicKey: ME }} onClose={() => {}} transactions={TXS as never} bills={q.get('bills') === '1'} />;
    }
    const draft = view === 'need'
        ? { type: 'need' as const, title: 'Help moving a couch', description: 'Two people for twenty minutes, this weekend.', category: 'labour', credits: null, priceType: 'fixed' as const, repeatable: false, cashAlsoNeeded: false }
        : { type: 'offer' as const, title: 'Lemons from my tree', description: 'Lemons from my tree, picked when you ask. Message me to arrange a pickup.', category: 'food', credits: null, priceType: 'fixed' as const, repeatable: false, cashAlsoNeeded: false };
    return <MapPage identity={IDENTITY as never} isMember={true} openDraft={draft} onDraftOpened={() => {}} />;
}

createRoot(document.getElementById('root')!).render(<Harness />);

/**
 * The Pricing Guide on its own, in the language ?lang= names, for e2e/pricing-guide-320.mjs (?offer=0: read-only rows).
 * Every /api call is answered by the check, so the items are core's built-in catalog.
 */
import { createRoot } from 'react-dom/client';
import type { UiLang } from '@beanpool/core';
import { showLanguage } from '../src/lib/language';
import { PricingGuideModal } from '../src/components/PricingGuideModal';
import '../src/index.css';

const params = new URLSearchParams(location.search);
const lang = (params.get('lang') ?? 'en') as UiLang;
const offer = params.get('offer') !== '0';
void showLanguage(lang).then(() => {
    createRoot(document.getElementById('root')!).render(<PricingGuideModal isOpen onClose={() => {}} onSelectOfferItem={offer ? () => {} : undefined} />);
});

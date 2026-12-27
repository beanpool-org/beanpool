/** The Market's category sheet on its own, in the language ?lang= names, for e2e/category-picker-320.mjs. Nothing here talks to a node. */
import { useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import type { UiLang } from '@beanpool/core';
import { showLanguage, shownLanguage, subscribeLanguage } from '../src/lib/language';
import { CategoryPickerModal } from '../src/components/CategoryPickerModal';
import '../src/index.css';

const lang = (new URLSearchParams(location.search).get('lang') ?? 'en') as UiLang;
/** Drawn again when the language changes, as the app's root is (lib/language.ts subscribeLanguage). */
function Harness() {
    useSyncExternalStore(subscribeLanguage, shownLanguage);
    // The Market's own side padding on a phone, so the tiles are as wide as they are there.
    return <div style={{ padding: '0 12px' }}><CategoryPickerModal visible selected="food" onSelect={() => {}} onClose={() => {}} /></div>;
}
(window as unknown as { showLanguageForTest: typeof showLanguage }).showLanguageForTest = showLanguage;
void showLanguage(lang).then(() => { createRoot(document.getElementById('root')!).render(<Harness />); });
